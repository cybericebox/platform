package event_test

import (
	"context"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventExerciseModel "github.com/cybericebox/platform/backend/internal/model/eventExercise"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

func (f *standFixture) order(t *testing.T) []uuid.UUID {
	t.Helper()
	list, err := f.uc.ListEventExercises(context.Background(), f.eventID)
	require.NoError(t, err)
	var active []eventExerciseModel.EventExercise
	for _, v := range list {
		active = append(active, eventExerciseModel.EventExercise{ID: v.ID, Status: v.Status, SortOrder: v.SortOrder, CreatedAt: v.CreatedAt})
	}
	return eventExerciseModel.OrderedActive(active)
}

func TestOrder_OneChangeOneJournalEntryAndTheVersion(t *testing.T) {
	f := newStandFixture(t)
	ctx := context.Background()
	before := f.order(t)
	require.Len(t, before, 2)
	after := []uuid.UUID{before[1], before[0]}
	entries := func() int {
		return f.count(t, `SELECT count(*) FROM event_journal WHERE event_id = $1 AND action = 'tasks.order_updated'`, f.eventID)
	}

	version, err := f.uc.SetEventExerciseOrder(eventModel.WithExpectedVersion(ctx, eventExerciseModel.OrderVersion(before)), f.eventID, after)
	require.NoError(t, err)
	require.Equal(t, eventExerciseModel.OrderVersion(after), version)
	require.Equal(t, after, f.order(t))
	require.Equal(t, 1, entries())

	// The version that was read before the change is stale now.
	_, err = f.uc.SetEventExerciseOrder(eventModel.WithExpectedVersion(ctx, eventExerciseModel.OrderVersion(before)), f.eventID, before)
	require.ErrorIs(t, err, eventModel.ErrEventModified.Err())

	// A set of ids that is not the attached one writes nothing.
	for name, ids := range map[string][]uuid.UUID{
		"one missing": {before[0]},
		"one twice":   {before[0], before[0]},
		"a stranger":  {before[0], uuid.Must(uuid.NewV7())},
	} {
		_, err = f.uc.SetEventExerciseOrder(ctx, f.eventID, ids)
		require.ErrorIs(t, err, eventModel.ErrEventModified.Err(), name)
	}
	require.Equal(t, after, f.order(t))
	require.Equal(t, 1, entries())
}

// A link to a big task that already left the event (left over from before detach cleaned them) is not read: it neither
// comes back to the organizer nor refuses the next write of the place.
func TestPlacement_ADeadLinkIsNotRead(t *testing.T) {
	f := newStandFixture(t)
	ctx := context.Background()
	sets := f.setIDs(t)
	first, second := sets[0], sets[1]
	_, err := f.uc.SetEventExercisePlacement(ctx, f.eventID, second, event.SetEventExercisePlacementInput{After: []uuid.UUID{first}})
	require.NoError(t, err)
	_, err = f.db.Pool.Exec(ctx, `UPDATE event_exercises SET status = 2, detached_at = now() WHERE id = $1`, first)
	require.NoError(t, err)

	require.Empty(t, f.view(t, second).After)
	_, err = f.uc.SetEventExercisePlacement(ctx, f.eventID, second, event.SetEventExercisePlacementInput{SortOrder: 3, After: f.view(t, second).After})
	require.NoError(t, err)
}
