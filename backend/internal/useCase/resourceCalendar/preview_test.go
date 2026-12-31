package resourceCalendarUseCase

import (
	"context"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// The preview answers for a waiting request what an approval would meet, and saves nothing.
func TestPreviewOfAResourceChangeSavesNothing(t *testing.T) {
	h := newHarness(t)
	ctx := context.Background()
	_, err := h.uc.SetEventResourceReservation(ctx, h.event.ID, EventReservationInput{}, uuid.Nil)
	require.NoError(t, err)
	before, err := h.store.GetEventReservation(ctx, h.event.ID)
	require.NoError(t, err)
	size, placement := before.Size, len(before.Placement)

	wanted := Amount{CPUMillicores: 90000, MemoryBytes: 100 << 30}
	v, err := h.uc.RequestResourceChange(ctx, h.event.ID, uuid.Must(uuid.NewV7()), ChangeInput{Size: &wanted, Reason: "growth"})
	require.NoError(t, err)
	rooms, err := h.uc.PreviewResourceChanges(ctx, []uuid.UUID{v.ID, uuid.Must(uuid.NewV7())})
	require.NoError(t, err)
	require.Len(t, rooms, 1)
	assert.False(t, rooms[v.ID].Fits)

	after, err := h.store.GetEventReservation(ctx, h.event.ID)
	require.NoError(t, err)
	assert.Equal(t, size, after.Size)
	assert.Len(t, after.Placement, placement)

	_, err = h.uc.DecideResourceChangeRequest(ctx, v.ID, false, "no", uuid.Nil, false)
	require.NoError(t, err)
	rooms, err = h.uc.PreviewResourceChanges(ctx, []uuid.UUID{v.ID})
	require.NoError(t, err)
	assert.Empty(t, rooms)
}
