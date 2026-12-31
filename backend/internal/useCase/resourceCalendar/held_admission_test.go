package resourceCalendarUseCase

import (
	"context"
	calModel "github.com/cybericebox/platform/backend/internal/model/resourceCalendar"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"
)

// Labs left outside every reservation take room, they do not close the platform; what they take is never
// given away twice.
func TestUncoveredLabsTakeRoomWithoutBlockingEveryone(t *testing.T) {
	ctx := context.Background()
	h := newHarness(t)
	gone := uuid.Must(uuid.NewV7())
	h.usage.u = Usage{ByEvent: map[uuid.UUID]Amount{gone: {CPUMillicores: 900, MemoryBytes: 1 << 30}}}
	size := Amount{CPUMillicores: 500, MemoryBytes: 1 << 30}
	room, err := h.uc.CheckTestLabRoom(ctx, uuid.Must(uuid.NewV7()), size, Amount{}, 0)
	require.NoError(t, err)
	require.True(t, room.Available)

	// All but 400m of the two agents runs outside reservations: a 500m lab has no real room, pool or not.
	h.usage.u = Usage{ByEvent: map[uuid.UUID]Amount{gone: {CPUMillicores: 19600, MemoryBytes: 1 << 30}}}
	room, err = h.uc.CheckTestLabRoom(ctx, uuid.Must(uuid.NewV7()), size, Amount{}, 0)
	require.NoError(t, err)
	require.False(t, room.Available)

	// Room for exactly one: the second of two starts does not get what the first took.
	h.usage.u = Usage{ByEvent: map[uuid.UUID]Amount{gone: {CPUMillicores: 19200, MemoryBytes: 1 << 30}}}
	_, err = h.uc.AdmitTestLab(ctx, TestLabRequest{ID: uuid.Must(uuid.NewV7()), Owner: uuid.Must(uuid.NewV7()), Size: size})
	require.NoError(t, err)
	_, err = h.uc.AdmitTestLab(ctx, TestLabRequest{ID: uuid.Must(uuid.NewV7()), Owner: uuid.Must(uuid.NewV7()), Size: size})
	require.True(t, is(err, calModel.ErrNoTestLabRoom), "%v", err)
}
