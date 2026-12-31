package assistantRunRepo

import (
	"context"
	"encoding/json"
	"time"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	repositoryTools "github.com/cybericebox/platform/backend/internal/delivery/repository/tools"
	assistantModel "github.com/cybericebox/platform/backend/internal/model/assistant"
	"github.com/cybericebox/platform/backend/pkg/safeconv"
)

// checkQueries are the queries of the checks of modules by solving them.
type checkQueries interface {
	CreateSolveCheckTask(context.Context, postgres.CreateSolveCheckTaskParams) error
	DescribeSolveCheck(context.Context, postgres.DescribeSolveCheckParams) error
	ListSolveCheckTasks(context.Context, uuid.UUID) ([]postgres.AssistantRunTask, error)
	SaveSolveCheckTask(context.Context, postgres.SaveSolveCheckTaskParams) error
	SetSolveCheckSolver(context.Context, postgres.SetSolveCheckSolverParams) (int64, error)
	SetSolveCheckSolverRemoved(context.Context, postgres.SetSolveCheckSolverRemovedParams) error
	SetSolveCheckClient(context.Context, postgres.SetSolveCheckClientParams) (int64, error)
	GetLatestSolveCheck(context.Context, uuid.UUID) (postgres.AssistantRun, error)
	ListSolveChecksWithSolvers(context.Context, int32) ([]uuid.UUID, error)
	SetSolveCheckTell(context.Context, postgres.SetSolveCheckTellParams) error
	ListSolveChecksToTell(context.Context, int32) ([]postgres.AssistantRun, error)
	ListIdleSolveCheckLabs(context.Context, postgres.ListIdleSolveCheckLabsParams) ([]postgres.ListIdleSolveCheckLabsRow, error)
	GetSolveCheckStamp(context.Context, postgres.GetSolveCheckStampParams) (time.Time, error)
}

func stampOf(t time.Time) pgtype.Timestamptz { return pgtype.Timestamptz{Time: t, Valid: !t.IsZero()} }

// CreateCheck stores a check with its tasks as one step, under the cap of the actor's active runs (ErrLimit). ErrActive when the
// module has an active check.
func (r *Repository) CreateCheck(ctx context.Context, run assistantModel.Run, tasks []assistantModel.SolveCheckTask, maxActive int, now time.Time) error {
	return r.createAll(ctx, []assistantModel.Run{run}, maxActive, now, func(ctx context.Context, q Queries) error {
		if err := q.DescribeSolveCheck(ctx, postgres.DescribeSolveCheckParams{ID: run.ID, SessionID: run.SessionID, ContentHash: run.ContentHash}); err != nil {
			return err
		}
		for _, t := range tasks {
			requires := t.Requires
			if requires == nil {
				requires = []string{}
			}
			if err := q.CreateSolveCheckTask(ctx, postgres.CreateSolveCheckTaskParams{
				RunID: run.ID, Position: safeconv.Int32(t.Position), TaskID: t.TaskID, TaskKey: t.Key, Name: t.Name, Requires: requires, JudgedByState: t.ByState,
				State: string(t.State), Outcome: string(t.Outcome), Reason: t.Reason, Now: now,
			}); err != nil {
				return err
			}
		}
		return nil
	})
}

// CheckTasks are the tasks of a check in the order of the module.
func (r *Repository) CheckTasks(ctx context.Context, run uuid.UUID) ([]assistantModel.SolveCheckTask, error) {
	rows, err := r.q.ListSolveCheckTasks(ctx, run)
	if err != nil {
		return nil, err
	}
	out := make([]assistantModel.SolveCheckTask, 0, len(rows))
	for _, t := range rows {
		task := assistantModel.SolveCheckTask{
			Position: int(t.Position), TaskID: t.TaskID, Key: t.TaskKey, Name: t.Name, Requires: t.Requires, ByState: t.JudgedByState,
			State: assistantModel.SolveTaskState(t.State), Outcome: assistantModel.SolveOutcome(t.Outcome), Reason: t.Reason,
			RequestID: t.RequestID, SolverID: t.SolverID, SolverAddress: t.SolverAddress, SolverEndsAt: timeOf(t.SolverEndsAt),
			SolverRemoved: t.SolverRemoved, Remade: t.Remade, Tries: int(t.Tries), Steps: int(t.Steps), Tokens: t.Tokens, TokensBefore: t.TokensBefore,
			Cost: t.Cost, ExpectedMinutes: int(t.ExpectedMinutes), Report: t.Report, StartedAt: timeOf(t.StartedAt), FinishedAt: timeOf(t.FinishedAt),
		}
		if err = json.Unmarshal(t.Judged, &task.Judged); err != nil {
			return nil, err
		}
		out = append(out, task)
	}
	return out, nil
}

// SaveCheckTask stores what the driver knows of a task: all but its solving run (SetCheckSolver, SetCheckSolverRemoved).
func (r *Repository) SaveCheckTask(ctx context.Context, run uuid.UUID, t assistantModel.SolveCheckTask, now time.Time) error {
	judged := t.Judged
	if judged == nil {
		judged = []assistantModel.SolveJudged{}
	}
	raw, err := json.Marshal(judged)
	if err != nil {
		return err
	}
	return r.q.SaveSolveCheckTask(ctx, postgres.SaveSolveCheckTaskParams{
		RunID: run, Position: safeconv.Int32(t.Position), State: string(t.State), Outcome: string(t.Outcome), Reason: t.Reason, Remade: t.Remade,
		Judged: raw, Tries: safeconv.Int32(t.Tries), Steps: safeconv.Int32(t.Steps), Tokens: t.Tokens, TokensBefore: t.TokensBefore,
		ExpectedMinutes: safeconv.Int32(t.ExpectedMinutes), Report: t.Report, StartedAt: stampOf(t.StartedAt), FinishedAt: stampOf(t.FinishedAt), Now: now,
	})
}

// SetCheckSolver records the solving run of a task: what it is asked with before it is asked (false when the check does not go
// on any more), then where it is.
func (r *Repository) SetCheckSolver(ctx context.Context, run uuid.UUID, t assistantModel.SolveCheckTask, now time.Time) (bool, error) {
	n, err := r.q.SetSolveCheckSolver(ctx, postgres.SetSolveCheckSolverParams{
		RunID: run, Position: safeconv.Int32(t.Position), RequestID: t.RequestID, SolverID: t.SolverID, SolverAddress: t.SolverAddress,
		SolverEndsAt: stampOf(t.SolverEndsAt), Now: now,
	})
	return n > 0, err
}

// SetCheckSolverRemoved records that the solving run is gone and what it used.
func (r *Repository) SetCheckSolverRemoved(ctx context.Context, run uuid.UUID, t assistantModel.SolveCheckTask, tokens int64, cost float64, now time.Time) error {
	return r.q.SetSolveCheckSolverRemoved(ctx, postgres.SetSolveCheckSolverRemovedParams{
		RunID: run, Position: safeconv.Int32(t.Position), RequestID: t.RequestID, Tokens: tokens, Cost: cost, Now: now,
	})
}

// SetCheckClient records the WireGuard client of the task that is solved now, "" when it is revoked. False: the check does not
// go on any more, so none is made.
func (r *Repository) SetCheckClient(ctx context.Context, run uuid.UUID, client string, now time.Time) (bool, error) {
	n, err := r.q.SetSolveCheckClient(ctx, postgres.SetSolveCheckClientParams{ID: run, AccessClient: client, Now: now})
	return n > 0, err
}

// LatestCheck is the last check of a module; found is false when there was none.
func (r *Repository) LatestCheck(ctx context.Context, exercise uuid.UUID) (assistantModel.Run, bool, error) {
	row, err := r.q.GetLatestSolveCheck(ctx, exercise)
	if repositoryTools.IsObjectNotFoundError(err) {
		return assistantModel.Run{}, false, nil
	}
	if err != nil {
		return assistantModel.Run{}, false, err
	}
	return toRun(row), true, nil
}

// ChecksWithSolvers are the checks that are over and still have a solving run to remove.
func (r *Repository) ChecksWithSolvers(ctx context.Context, limit int) ([]uuid.UUID, error) {
	return r.q.ListSolveChecksWithSolvers(ctx, safeconv.Int32(limit))
}

// SetCheckTell records until when the chat of a check is told how it went; the zero time: not any more.
func (r *Repository) SetCheckTell(ctx context.Context, run uuid.UUID, until time.Time) error {
	return r.q.SetSolveCheckTell(ctx, postgres.SetSolveCheckTellParams{ID: run, TellUntil: stampOf(until)})
}

// ChecksToTell are the checks that are over and whose chat was not told yet.
func (r *Repository) ChecksToTell(ctx context.Context, limit int) ([]assistantModel.Run, error) {
	rows, err := r.q.ListSolveChecksToTell(ctx, safeconv.Int32(limit))
	return toRuns(rows), err
}

// IdleCheckLabs are the live test labs of checks that are over.
func (r *Repository) IdleCheckLabs(ctx context.Context, now time.Time, limit int) ([]assistantModel.RunLab, error) {
	rows, err := r.q.ListIdleSolveCheckLabs(ctx, postgres.ListIdleSolveCheckLabsParams{Now: now, MaxRows: safeconv.Int32(limit)})
	if err != nil {
		return nil, err
	}
	out := make([]assistantModel.RunLab, 0, len(rows))
	for _, row := range rows {
		out = append(out, assistantModel.RunLab{DeployID: row.DeployID, Owner: row.ActorID})
	}
	return out, nil
}

// CheckStamp moves whenever a check moves that the person started since the given time.
func (r *Repository) CheckStamp(ctx context.Context, actor uuid.UUID, since time.Time) (time.Time, error) {
	return r.q.GetSolveCheckStamp(ctx, postgres.GetSolveCheckStampParams{ActorID: actor, Since: since})
}
