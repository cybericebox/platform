package event_test

import (
	"context"
	"encoding/json"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	eventExerciseModel "github.com/cybericebox/platform/backend/internal/model/eventExercise"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// Showing a module and opening it are two things: before its opening it may be hidden altogether, after its end it may
// disappear. A hidden module is not on the board, not counted and not named anywhere a participant reads; the points of
// its solves stay.
func TestHiddenModuleIsNotToldToParticipants(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	ids := f.modules(t)
	yes, no := true, false
	set := func(s eventExerciseModel.Showing) {
		t.Helper()
		_, err := f.uc.SetModulesShowing(ctx, f.eventID, ids, s)
		require.NoError(t, err)
	}
	board := func() (int, int, string) {
		t.Helper()
		view, err := f.uc.ListOwnBoard(ctx, f.eventID, f.captainID)
		require.NoError(t, err)
		raw, err := json.Marshal(view)
		require.NoError(t, err)
		return len(view.Challenges), len(view.BigTasks), string(raw)
	}
	tasks, modules, _ := board()
	require.NotZero(t, tasks)
	require.NotZero(t, modules)

	// Waiting for the button: listed locked by default, gone when the organiser hides it until the opening.
	set(eventExerciseModel.Showing{OpenMode: eventExerciseModel.OpenByButton})
	_, locked, _ := board()
	require.Equal(t, modules, locked, "shown before the opening by default")
	set(eventExerciseModel.Showing{OpenMode: eventExerciseModel.OpenByButton, ShownBeforeOpen: &no})
	tasks2, hidden, _ := board()
	require.Zero(t, tasks2)
	require.Zero(t, hidden)
	// The setting stays when a later save does not name it.
	set(eventExerciseModel.Showing{OpenMode: eventExerciseModel.OpenByButton})
	_, hidden, _ = board()
	require.Zero(t, hidden)
	// While it is open it is always shown.
	set(eventExerciseModel.Showing{OpenMode: eventExerciseModel.OpenWithPart, ShownBeforeOpen: &no})
	_, open, _ := board()
	require.Equal(t, modules, open)

	result, err := f.submit("ICE{x}")
	require.NoError(t, err)
	require.True(t, result.Correct)
	before, err := f.uc.ListOwnScoreTimeline(ctx, f.eventID, f.captainID)
	require.NoError(t, err)
	require.Len(t, before, 1)
	statistics := func() string {
		content, contentErr := f.uc.GetParticipationStats(ctx, f.eventID, f.captainID)
		require.NoError(t, contentErr)
		raw, contentErr := json.Marshal(content)
		require.NoError(t, contentErr)
		return string(raw)
	}
	require.Contains(t, statistics(), before[0].EventChallengeID.String())

	// Closed and kept: readable. Closed and gone: nothing of it, the points stay.
	f.run(t, `UPDATE event_exercises SET close_at = now() - interval '1 minute' WHERE event_id = $1`, f.eventID)
	_, kept, _ := board()
	require.Equal(t, modules, kept, "kept by default")
	set(eventExerciseModel.Showing{OpenMode: eventExerciseModel.OpenWithPart, KeptAfterClose: eventExerciseModel.OptionalBool{Set: true, Value: &no}})
	f.run(t, `UPDATE event_exercises SET close_at = now() - interval '1 minute' WHERE event_id = $1`, f.eventID)
	gone, none, raw := board()
	require.Zero(t, gone)
	require.Zero(t, none)
	require.NotContains(t, raw, before[0].EventChallengeID.String())
	after, err := f.uc.ListOwnScoreTimeline(ctx, f.eventID, f.captainID)
	require.NoError(t, err)
	require.Len(t, after, 1)
	require.Equal(t, before[0].Points, after[0].Points)
	require.NotContains(t, statistics(), before[0].EventChallengeID.String())
	snapshot, err := f.uc.GetResultsSnapshot(ctx, f.eventID, event.ResultsAccess{UserID: &f.captainID}, false)
	if err == nil {
		read, marshalErr := json.Marshal(snapshot)
		require.NoError(t, marshalErr)
		require.NotContains(t, string(read), before[0].EventChallengeID.String())
	}
	_, err = f.uc.ListChallengeSolves(ctx, f.eventID, f.captainID, before[0].EventChallengeID, uuid.Nil, 20)
	require.Error(t, err, "a hidden task has no page")

	set(eventExerciseModel.Showing{OpenMode: eventExerciseModel.OpenWithPart, KeptAfterClose: eventExerciseModel.OptionalBool{Set: true, Value: &yes}})
	f.run(t, `UPDATE event_exercises SET close_at = now() - interval '1 minute' WHERE event_id = $1`, f.eventID)
	_, back, _ := board()
	require.Equal(t, modules, back)
}
