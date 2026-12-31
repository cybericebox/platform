package resourceCalendarUseCase

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	calModel "github.com/cybericebox/platform/backend/internal/model/resourceCalendar"
)

// With no room now the answer lists the quarter hours from which the whole length is free, and each of them books; a
// start off the quarter is refused with the field named.
func TestNoRoomListsBookableStarts(t *testing.T) {
	h := newHarness(t)
	ctx, owner := context.Background(), uuid.Must(uuid.NewV7())
	lab := Amount{CPUMillicores: 3000, MemoryBytes: 4 << 30}
	h.planner.need.Teams = 18
	h.planner.need.PerTeam = Amount{CPUMillicores: 1000, MemoryBytes: 1 << 30}
	_, err := h.uc.SetEventResourceReservation(ctx, h.event.ID, EventReservationInput{BufferPercent: ptr(0)}, uuid.Nil)
	require.NoError(t, err)

	room, err := h.uc.CheckTestLabRoom(ctx, owner, lab, Amount{}, 2*time.Hour)
	require.NoError(t, err)
	require.False(t, room.Available)
	require.NotEmpty(t, room.Starts)
	require.NotNil(t, room.NearestFrom)
	assert.Equal(t, *room.NearestFrom, room.Starts[0])
	for _, start := range room.Starts {
		assert.True(t, start.Equal(start.Truncate(calModel.SlotDuration)), "%s", start)
	}

	_, err = h.uc.BookTestLab(ctx, owner, room.Starts[0].Add(5*time.Minute), 2*time.Hour, lab, Amount{})
	assert.True(t, is(err, calModel.ErrBookingStartNotRound), "%v", err)
	_, err = h.uc.BookTestLab(ctx, owner, room.Starts[0], 2*time.Hour, lab, Amount{})
	require.NoError(t, err)
}
