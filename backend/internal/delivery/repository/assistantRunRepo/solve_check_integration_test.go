package assistantRunRepo_test

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/assistantRunRepo"
	assistantModel "github.com/cybericebox/platform/backend/internal/model/assistant"
)

// A check goes from its tasks to its end over the real tables: one active check of a module, a judgement and a use that are kept
// once, and nothing asked for after a stop.
func TestSolveCheckOverTheTables(t *testing.T) {
	repo, actor, deploy, end := idleRig(t, "check@example.com")
	ctx := context.Background()
	now := time.Now().UTC().Truncate(time.Microsecond)
	check := opponentRun(actor, uuid.Must(uuid.NewV7()), deploy(now.Add(time.Hour)), 0, 0, now)
	check.Role, check.SessionID, check.ContentHash = assistantModel.RoleCheck, "chat-1", "h1"
	tasks := []assistantModel.SolveCheckTask{
		{Position: 0, TaskID: uuid.Must(uuid.NewV7()), Key: "one", Name: "First", State: assistantModel.SolvePending, ByState: true},
		{Position: 1, TaskID: uuid.Must(uuid.NewV7()), Key: "two", Name: "Second", Requires: []string{"one"}, State: assistantModel.SolveDone, Outcome: assistantModel.SolveUnchecked, Reason: assistantModel.SolveReasonWeb},
	}
	require.NoError(t, repo.CreateCheck(ctx, check, tasks, 5, now))
	second := check
	second.ID, second.VariantID = uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	require.ErrorIs(t, repo.CreateCheck(ctx, second, tasks, 5, now), assistantRunRepo.ErrActive, "another variant of the same module")

	got, found, err := repo.LatestCheck(ctx, check.ExerciseID)
	require.NoError(t, err)
	require.True(t, found)
	require.Equal(t, check.ID, got.ID)
	require.Equal(t, "chat-1 h1", got.SessionID+" "+got.ContentHash)
	stored, err := repo.CheckTasks(ctx, check.ID)
	require.NoError(t, err)
	require.Len(t, stored, 2)
	require.Equal(t, []string{"one"}, stored[1].Requires)
	require.Equal(t, assistantModel.SolveReasonWeb, stored[1].Reason)
	require.True(t, stored[0].ByState)

	// Nothing is asked for before the check runs, and nothing after it ended.
	task := stored[0]
	task.RequestID = "r1"
	going, err := repo.SetCheckSolver(ctx, check.ID, task, now)
	require.NoError(t, err)
	require.False(t, going)
	_, err = repo.SetRunning(ctx, check.ID, now)
	require.NoError(t, err)
	going, err = repo.SetCheckSolver(ctx, check.ID, task, now)
	require.NoError(t, err)
	require.True(t, going)
	going, err = repo.SetCheckClient(ctx, check.ID, "g-1", now)
	require.NoError(t, err)
	require.True(t, going)

	before, err := repo.CheckStamp(ctx, actor, now.Add(-time.Hour))
	require.NoError(t, err)
	task.State, task.Tokens, task.TokensBefore, task.Tries, task.StartedAt = assistantModel.SolveRunning, 700, 100, 1, now
	task.Judged = []assistantModel.SolveJudged{{Number: 1, Judgement: "rejected", At: now}}
	task.Report = []byte(`{"task": "First"}`)
	require.NoError(t, repo.SaveCheckTask(ctx, check.ID, task, now.Add(time.Minute)))
	after, err := repo.CheckStamp(ctx, actor, now.Add(-time.Hour))
	require.NoError(t, err)
	require.True(t, after.After(before), "a step of a task moves the stamp")

	// The run is removed by the stop and by the leader: what it used counts once.
	require.NoError(t, repo.SetCheckSolverRemoved(ctx, check.ID, task, 900, 0.5, now))
	require.NoError(t, repo.SetCheckSolverRemoved(ctx, check.ID, task, 900, 0.5, now))
	stored, err = repo.CheckTasks(ctx, check.ID)
	require.NoError(t, err)
	require.InDelta(t, 0.5, stored[0].Cost, 1e-9)
	require.EqualValues(t, 1000, stored[0].Tokens)
	require.True(t, stored[0].SolverRemoved)
	require.Len(t, stored[0].Judged, 1)
	require.Equal(t, now, stored[0].StartedAt.UTC())

	require.NoError(t, repo.SetCheckTell(ctx, check.ID, now.Add(time.Hour)))
	waiting, err := repo.ChecksToTell(ctx, 10)
	require.NoError(t, err)
	require.Empty(t, waiting, "a check that goes on is not told of")
	end(check)
	waiting, err = repo.ChecksToTell(ctx, 10)
	require.NoError(t, err)
	require.Len(t, waiting, 1)
	require.NoError(t, repo.SetCheckTell(ctx, check.ID, time.Time{}))
	waiting, err = repo.ChecksToTell(ctx, 10)
	require.NoError(t, err)
	require.Empty(t, waiting)

	task.RequestID, task.SolverID = "r2", ""
	going, err = repo.SetCheckSolver(ctx, check.ID, task, now)
	require.NoError(t, err)
	require.False(t, going, "a check that is over asks for nothing")
	going, err = repo.SetCheckClient(ctx, check.ID, "g-2", now)
	require.NoError(t, err)
	require.False(t, going)
	left, err := repo.ChecksWithSolvers(ctx, 10)
	require.NoError(t, err)
	require.Empty(t, left)
	task.SolverID = "late"
	going, err = repo.SetCheckSolver(ctx, check.ID, task, now)
	require.NoError(t, err)
	require.True(t, going, "one that came after the stop is recorded, so it is removed")
	left, err = repo.ChecksWithSolvers(ctx, 10)
	require.NoError(t, err)
	require.Equal(t, []uuid.UUID{check.ID}, left)
	labs, err := repo.IdleCheckLabs(ctx, now, 10)
	require.NoError(t, err)
	require.Equal(t, []assistantModel.RunLab{{DeployID: check.DeployID, Owner: actor}}, labs)
}
