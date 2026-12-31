package resourceCalendarUseCase

import (
	"context"
	eventLabModel "github.com/cybericebox/platform/backend/internal/model/eventLab"
	calModel "github.com/cybericebox/platform/backend/internal/model/resourceCalendar"
	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"
	"testing"
	"time"
)

func TestHeldUnknownDoesNotBecomeFreeAtCalendarBoundary(t *testing.T) {
	ctx := context.Background()
	h := newHarness(t)
	held := Amount{CPUMillicores: 750, MemoryBytes: 512 << 20}
	h.usage.u = Usage{ByEvent: map[uuid.UUID]Amount{h.event.ID: held}, StorageByEvent: map[uuid.UUID]eventLabModel.StorageBudget{h.event.ID: {SnapshotQuotaBytes: 1 << 30}}}
	got, err := h.uc.uncoveredHeld(ctx, h.store, h.clock, uuid.Nil)
	require.NoError(t, err)
	require.Equal(t, held, got, "without a reservation everything held is taken out of the free room")

	r := &calModel.Reservation{ID: uuid.Must(uuid.NewV7()), Kind: calModel.KindEvent, EventID: &h.event.ID, Teams: 1, Size: Amount{CPUMillicores: 1000, MemoryBytes: 1 << 30}, SizeSnapshotQuotaBytes: 1 << 30, Window: calModel.Window{Start: h.clock.Add(-time.Hour), End: h.clock.Add(time.Hour)}, Placement: []calModel.Share{{AgentID: uuid.Must(uuid.NewV7()), Units: 1}}}
	require.NoError(t, h.uc.requireOwnHeld(ctx, h.store, h.clock, r))
	require.NoError(t, h.store.CreateReservation(ctx, r))
	got, err = h.uc.uncoveredHeld(ctx, h.store, h.clock, uuid.Nil)
	require.NoError(t, err)
	require.Equal(t, Amount{}, got)

	got, err = h.uc.uncoveredHeld(ctx, h.store, r.Window.End, uuid.Nil)
	require.NoError(t, err)
	require.Equal(t, held, got, "the end of the window does not free what still runs")
	require.Error(t, h.uc.requireOwnHeld(ctx, h.store, r.Window.End, r))
}

func TestUnknownSizeCountsAsTheDeclaredMaximum(t *testing.T) {
	ctx := context.Background()
	h := newHarness(t)
	h.usage.u = Usage{UnaccountedByEvent: map[uuid.UUID]bool{h.event.ID: true}}
	got, err := h.uc.uncoveredHeld(ctx, h.store, h.clock, uuid.Nil)
	require.NoError(t, err)
	require.Equal(t, Amount{CPUMillicores: 8000, MemoryBytes: 16 << 30}, got, "the plan of the event: 8 teams")

	h.planner.need = Need{}
	_, err = h.uc.uncoveredHeld(ctx, h.store, h.clock, uuid.Nil)
	require.True(t, is(err, calModel.ErrNotEnoughReserved), "not even a maximum is known: %v", err)
}

func TestOccupyTakesHeldRoomFromTheLargestAgentFirst(t *testing.T) {
	agents := []calModel.Agent{{Capacity: Amount{CPUMillicores: 1000, MemoryBytes: 100}}, {Capacity: Amount{CPUMillicores: 3000, MemoryBytes: 100}}}
	got := occupy(agents, Amount{CPUMillicores: 3500, MemoryBytes: 150})
	require.Equal(t, Amount{CPUMillicores: 500, MemoryBytes: 50}, got[0].Capacity)
	require.Equal(t, Amount{}, got[1].Capacity)
	require.EqualValues(t, 3000, agents[1].Capacity.CPUMillicores, "the agents given in are not changed")
}
