package event_test

import (
	"context"
	"encoding/json"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/exerciseRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventExerciseModel "github.com/cybericebox/platform/backend/internal/model/eventExercise"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// afterFixture: the main big task of the fixture and a second one, optionally in parts.
type afterFixture struct {
	*flagAttemptFixture
	main, other uuid.UUID
	base        time.Time
}

func newAfterFixture(t *testing.T) afterFixture {
	t.Helper()
	f := newFlagAttemptFixture(t)
	a := afterFixture{flagAttemptFixture: f, other: f.otherBigTask(t, 0), base: time.Now().Truncate(time.Hour).Add(2 * time.Hour)}
	require.NoError(t, f.db.Pool.QueryRow(context.Background(), "SELECT event_exercise_id FROM event_challenges WHERE id = $1", f.staticChallenge).Scan(&a.main))
	return a
}

// withActiveOther makes the second big task a real active attachment of an exercise of its own (the copy of the board tests is
// a superseded revision, which the order of the big tasks refuses as a task to wait for).
func (a afterFixture) withActiveOther(t *testing.T) afterFixture {
	t.Helper()
	ctx := context.Background()
	now := time.Now().UTC()
	exercises := exerciseRepo.New(a.db.Queries)
	value, err := exerciseModel.NewExercise("Order "+uuid.Must(uuid.NewV7()).String()[24:], "desc", []string{"web"}, uuid.Nil, now)
	require.NoError(t, err)
	value.AccessLevel, value.OriginEventID = exerciseModel.AccessOriginEvent, uuid.NullUUID{UUID: a.eventID, Valid: true}
	value, err = exercises.Create(ctx, value)
	require.NoError(t, err)
	taskID := uuid.Must(uuid.NewV7())
	variant := exerciseModel.Variant{ID: uuid.Must(uuid.NewV7()), Tasks: []exerciseModel.Task{{ID: taskID, Name: "Find the flag", Description: json.RawMessage(`{"blocks":[]}`),
		Difficulty: exerciseModel.DifficultyEasy, Check: exerciseModel.FlagCheck("ICE{x}")}}}
	variant.Topology.Devices = []exerciseModel.Device{}
	draft, err := exercises.ForceUpsertDraft(ctx, value.ID, uuid.Must(uuid.NewV7()), exerciseModel.ExerciseVersion{Variants: []exerciseModel.Variant{variant}}, now, uuid.NullUUID{})
	require.NoError(t, err)
	_, err = exercises.Publish(ctx, value.ID, now)
	require.NoError(t, err)
	attachment, err := a.db.Queries.CreateEventExercise(ctx, postgres.CreateEventExerciseParams{ID: uuid.Must(uuid.NewV7()), EventID: a.eventID, ExerciseID: value.ID, ExerciseVersionID: draft.ID, Revision: 1, CreatedAt: now})
	require.NoError(t, err)
	_, err = a.db.Queries.CreateEventChallenge(ctx, postgres.CreateEventChallengeParams{ID: uuid.Must(uuid.NewV7()), EventExerciseID: attachment.ID, TaskID: taskID, Points: 100, Published: true, Snapshot: []byte(`{"name":"Other"}`), CreatedAt: now})
	require.NoError(t, err)
	a.other = attachment.ID
	return a
}

// part inserts a part (no validation of the schedule: the tests move tasks and teams, not time).
func (a afterFixture) part(t *testing.T, name string, chosen bool, slot int, teams ...uuid.UUID) uuid.UUID {
	t.Helper()
	id := uuid.Must(uuid.NewV7())
	mode := 0
	if chosen {
		mode = 1
	}
	// slots are the hours after the next full hour: parts that have not begun, one after another
	opens := a.base.Add(time.Duration(slot) * time.Hour)
	_, err := a.db.Pool.Exec(context.Background(), "INSERT INTO event_stages(id,event_id,name,opens_at,closes_at,created_at,updated_at,participants_mode) VALUES($1,$2,$3,$4,$5,$6,$6,$7)",
		id, a.eventID, name, opens, opens.Add(time.Hour), a.base, mode)
	require.NoError(t, err)
	for _, team := range teams {
		_, err = a.db.Pool.Exec(context.Background(), "INSERT INTO event_stage_teams(stage_id,event_id,team_id,added_at) VALUES($1,$2,$3,now())", id, a.eventID, team)
		require.NoError(t, err)
	}
	return id
}

// runningPart is a part for chosen teams that is open now.
func (a afterFixture) runningPart(t *testing.T, teams ...uuid.UUID) uuid.UUID {
	t.Helper()
	id := uuid.Must(uuid.NewV7())
	now := time.Now()
	_, err := a.db.Pool.Exec(context.Background(), "INSERT INTO event_stages(id,event_id,name,opens_at,closes_at,created_at,updated_at,participants_mode) VALUES($1,$2,'Running final',$3,$4,$5,$5,1)",
		id, a.eventID, now.Add(-time.Minute), now.Add(time.Hour), now)
	require.NoError(t, err)
	for _, team := range teams {
		_, err = a.db.Pool.Exec(context.Background(), "INSERT INTO event_stage_teams(stage_id,event_id,team_id,added_at) VALUES($1,$2,$3,now())", id, a.eventID, team)
		require.NoError(t, err)
	}
	return id
}

func (a afterFixture) put(t *testing.T, exercise, part uuid.UUID) {
	t.Helper()
	var stage *uuid.UUID
	if part != uuid.Nil {
		stage = &part
	}
	_, err := a.db.Pool.Exec(context.Background(), "UPDATE event_exercises SET stage_id = $2 WHERE id = $1", exercise, stage)
	require.NoError(t, err)
}

func (a afterFixture) wait(t *testing.T, task, after uuid.UUID) {
	t.Helper()
	_, err := a.db.Pool.Exec(context.Background(), "INSERT INTO event_exercise_after (event_id, event_exercise_id, after_id) VALUES ($1, $2, $3)", a.eventID, task, after)
	require.NoError(t, err)
}

func (a afterFixture) setAfter(task uuid.UUID, after ...uuid.UUID) error {
	_, err := a.uc.SetEventExercisePlacement(context.Background(), a.eventID, task, event.SetEventExercisePlacementInput{After: after})
	return err
}

// F1: a big task that waits for another one names it only when the team sees it.
func TestAfter_BoardNamesOnlyBigTasksTheTeamSees(t *testing.T) {
	for name, hide := range map[string]string{
		"detached":      "UPDATE event_exercises SET status = 2 WHERE id = $1",
		"nothing there": "UPDATE event_challenges SET published = false WHERE event_exercise_id = $1",
	} {
		t.Run(name, func(t *testing.T) {
			a := newAfterFixture(t)
			a.wait(t, a.main, a.other)
			_, err := a.db.Pool.Exec(context.Background(), hide, a.other)
			require.NoError(t, err)
			for _, task := range a.board(t).BigTasks {
				require.NotEqual(t, a.other, task.ID, "the hidden big task is not listed")
				for _, after := range task.After {
					require.NotEqual(t, a.other, after.ID, "the board names a big task the team has no board entry for: %s", after.Name)
				}
				if task.ID == a.main {
					require.NotEqual(t, "dependency", task.Reason, "the task waits for nothing the team can do")
				}
			}
		})
	}
}

// F1b: a link that exists from before to a task of a part the team is not in locks nobody for ever and names nothing.
func TestAfter_APartTheTeamIsNotInDoesNotLockTheTeam(t *testing.T) {
	a := newAfterFixture(t)
	a.wait(t, a.main, a.other)
	a.put(t, a.other, a.runningPart(t, a.redID))
	for _, task := range a.board(t).BigTasks {
		require.NotEqual(t, a.other, task.ID)
		if task.ID == a.main {
			require.NotEqual(t, "dependency", task.Reason, "the task waits for a task the team can never do")
			require.Empty(t, task.After)
		}
	}
}

func TestAfter_OnlyTasksEveryTeamCanSeeAreAllowed(t *testing.T) {
	a := newAfterFixture(t).withActiveOther(t)
	everybodyEarlier := a.part(t, "Qualifying", false, 0)
	chosen := a.part(t, "Final", true, 1, a.redID)
	everybodyLater := a.part(t, "Later", false, 2)

	// a task of a part for chosen teams, from outside it
	a.put(t, a.other, chosen)
	require.ErrorIs(t, a.setAfter(a.main, a.other), eventExerciseModel.ErrEventExerciseAfterPart.Err())
	// ...but inside the same part
	a.put(t, a.main, chosen)
	require.NoError(t, a.setAfter(a.main, a.other))
	require.NoError(t, a.setAfter(a.main))
	// a part for everybody that does not begin later
	a.put(t, a.main, chosen)
	a.put(t, a.other, everybodyEarlier)
	require.NoError(t, a.setAfter(a.main, a.other))
	require.NoError(t, a.setAfter(a.main))
	// a part for everybody that begins later
	a.put(t, a.other, everybodyLater)
	require.ErrorIs(t, a.setAfter(a.main, a.other), eventExerciseModel.ErrEventExerciseAfterPart.Err())
	// a whole-event task is for everybody
	a.put(t, a.other, uuid.Nil)
	require.NoError(t, a.setAfter(a.main, a.other))
}

func TestAfter_MovingATaskToAnotherPartIsChecked(t *testing.T) {
	a := newAfterFixture(t).withActiveOther(t)
	chosen := a.part(t, "Final", true, 0, a.redID)
	require.NoError(t, a.setAfter(a.main, a.other))
	// the task it waits for goes into a part for chosen teams
	_, err := a.uc.SetEventExerciseStage(context.Background(), a.eventID, a.other, &chosen)
	require.ErrorIs(t, err, eventExerciseModel.ErrEventExerciseAfterPart.Err())
	// the task that waits goes into a part for chosen teams, the one it waits for stays for everybody: fine
	_, err = a.uc.SetEventExerciseStage(context.Background(), a.eventID, a.main, &chosen)
	require.NoError(t, err)
	// and now the one it waits for cannot be moved away from everybody into another part for chosen teams
	other := a.part(t, "Other final", true, 1, a.redID)
	_, err = a.uc.SetEventExerciseStage(context.Background(), a.eventID, a.other, &other)
	require.ErrorIs(t, err, eventExerciseModel.ErrEventExerciseAfterPart.Err())
}

func TestAfter_ChangingTheTeamsOfAPartIsChecked(t *testing.T) {
	a := newAfterFixture(t).withActiveOther(t)
	a.openingPart(t)
	part := a.part(t, "Final", false, 0)
	a.put(t, a.other, part)
	require.NoError(t, a.setAfter(a.main, a.other))
	// the part is for everybody: the teams may not be chosen while a task of another part waits for it
	_, err := a.uc.SetStageTeams(context.Background(), a.eventID, part, event.SetStageTeamsInput{Mode: eventModel.ParticipantsChosen, TeamIDs: []uuid.UUID{a.redID}}, a.ownerID)
	require.ErrorIs(t, err, eventExerciseModel.ErrEventExerciseAfterPart.Err())
	// when nothing waits for it, the choice goes through
	require.NoError(t, a.setAfter(a.main))
	_, err = a.uc.SetStageTeams(context.Background(), a.eventID, part, event.SetStageTeamsInput{Mode: eventModel.ParticipantsChosen, TeamIDs: []uuid.UUID{a.redID}}, a.ownerID)
	require.NoError(t, err)
}
