package event_test

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	eventExerciseModel "github.com/cybericebox/platform/backend/internal/model/eventExercise"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

func (f *flagAttemptFixture) bigTaskID(t *testing.T) uuid.UUID {
	t.Helper()
	var id uuid.UUID
	require.NoError(t, f.db.Pool.QueryRow(context.Background(), `SELECT event_exercise_id FROM event_challenges WHERE id = $1`, f.staticChallenge).Scan(&id))
	return id
}

func (f *flagAttemptFixture) openedEntries(t *testing.T) int {
	t.Helper()
	journal, err := f.uc.ListEventJournal(context.Background(), f.eventID, event.JournalFilter{Actions: []string{"tasks.opened"}}, uuid.Nil, 50)
	require.NoError(t, err)
	return len(journal.Items)
}

// The button opens a big task once, by the clock of the database; a second press changes nothing and writes nothing.
func TestOpenBigTask_OnceAndForTheTeamsAtOnce(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	f.setPlace(t, 2, nil, nil, nil)
	id := f.bigTaskID(t)
	task := f.mainBigTask(t)
	require.Equal(t, "closed", task.State)
	require.Equal(t, "button", task.Reason)
	_, err := f.submit("ICE{x}")
	require.Error(t, err, "before the press nothing is accepted")

	first, err := f.uc.OpenEventExercise(ctx, f.eventID, id, f.ownerID)
	require.NoError(t, err)
	require.NotNil(t, first.OpenedAt)
	require.Less(t, time.Since(*first.OpenedAt).Abs(), time.Minute)
	task = f.mainBigTask(t)
	require.Equal(t, "open", task.State, "the teams are in from the press")
	require.Len(t, f.board(t).Challenges, 1)

	second, err := f.uc.OpenEventExercise(ctx, f.eventID, id, f.ownerID)
	require.NoError(t, err)
	require.True(t, first.OpenedAt.Equal(*second.OpenedAt), "the same moment")
	require.Equal(t, 1, f.openedEntries(t), "written once")
}

func TestOpenBigTask_OnlyByTheButton(t *testing.T) {
	f := newFlagAttemptFixture(t)
	id := f.bigTaskID(t)
	for _, mode := range []int16{0, 1} {
		opens := time.Now().Add(time.Hour).UTC()
		var at *time.Time
		if mode == 1 {
			at = &opens
		}
		f.setPlace(t, mode, at, nil, nil)
		_, err := f.uc.OpenEventExercise(context.Background(), f.eventID, id, f.ownerID)
		require.ErrorIs(t, err, eventExerciseModel.ErrEventExerciseNotByButton.Err())
	}
	_, err := f.uc.OpenEventExercise(context.Background(), f.eventID, uuid.Must(uuid.NewV7()), f.ownerID)
	require.ErrorIs(t, err, eventExerciseModel.ErrEventExerciseNotFound.Err())
	require.Zero(t, f.openedEntries(t))
}

func TestOpenBigTask_NeedsTheEventAndThePartRunning(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	id := f.bigTaskID(t)
	f.setPlace(t, 2, nil, nil, nil)
	f.shiftLifecycle(t, time.Hour, 3*time.Hour)
	_, err := f.uc.OpenEventExercise(ctx, f.eventID, id, f.ownerID)
	require.ErrorIs(t, err, eventExerciseModel.ErrEventExerciseNotRunning.Err(), "before the start")
	f.shiftLifecycle(t, -3*time.Hour, -time.Hour)
	_, err = f.uc.OpenEventExercise(ctx, f.eventID, id, f.ownerID)
	require.ErrorIs(t, err, eventExerciseModel.ErrEventExerciseNotRunning.Err(), "after the end")

	f.shiftLifecycle(t, -10*time.Minute, 6*time.Hour)
	now := time.Now().UTC().Truncate(time.Microsecond)
	stage, err := f.uc.CreateEventStage(ctx, f.eventID, event.CreateStageInput{Name: "Later", OpensAt: now.Add(2 * time.Hour), ClosesAt: partEnd(now.Add(3 * time.Hour))})
	require.NoError(t, err)
	_, err = f.uc.SetEventExerciseStage(ctx, f.eventID, id, &stage.ID)
	require.NoError(t, err)
	_, err = f.uc.OpenEventExercise(ctx, f.eventID, id, f.ownerID)
	require.ErrorIs(t, err, eventExerciseModel.ErrEventExerciseNotRunning.Err(), "the part has not begun")
	require.Zero(t, f.openedEntries(t))
}
