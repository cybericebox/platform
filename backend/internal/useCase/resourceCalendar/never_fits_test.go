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

// A virtual machine of the default size (2 vCPU, 4 GiB) has more cores for its memory than any container size: an agent
// that places devices up to 8 vCPU and 16 GiB takes it.
func TestAVirtualMachineFitsAnAgentThatPlacesIt(t *testing.T) {
	h := newHarness(t)
	for i := range h.agents.records {
		withMaxDevice(&h.agents.records[i], 8000, 16<<30)
	}
	vm := Amount{CPUMillicores: 2000, MemoryBytes: 4 << 30}
	room, err := h.uc.CheckTestLabRoom(context.Background(), uuid.Must(uuid.NewV7()), vm, vm, time.Hour)
	require.NoError(t, err)
	assert.True(t, room.Available, "%+v", room)
}

func TestATestLabThatNeverFitsSaysWhyAndOffersNoWindow(t *testing.T) {
	h := newHarness(t)
	ctx, owner := context.Background(), uuid.Must(uuid.NewV7())
	for i := range h.agents.records {
		withMaxDevice(&h.agents.records[i], 1000, 4<<30)
	}
	small := Amount{CPUMillicores: 500, MemoryBytes: 1 << 30}
	for why, c := range map[string]struct{ size, device Amount }{
		NeverDevice: {Amount{CPUMillicores: 2000, MemoryBytes: 4 << 30}, Amount{CPUMillicores: 2000, MemoryBytes: 4 << 30}},
		NeverTotal:  {Amount{CPUMillicores: 1000 * 1000, MemoryBytes: 1 << 40}, small},
	} {
		room, err := h.uc.CheckTestLabRoom(ctx, owner, c.size, c.device, time.Hour)
		require.NoError(t, err)
		assert.False(t, room.Available, why)
		assert.Nil(t, room.NearestFrom, why)
		assert.Equal(t, why, room.Never)
		_, err = h.uc.AdmitTestLab(ctx, TestLabRequest{ID: uuid.Must(uuid.NewV7()), Owner: owner, Size: c.size, LargestDevice: c.device, Lease: time.Hour})
		assert.True(t, is(err, calModel.ErrTestLabNeverFits), "%s: %v", why, err)
	}
	h.agents.records = nil
	room, err := h.uc.CheckTestLabRoom(ctx, owner, small, small, time.Hour)
	require.NoError(t, err)
	assert.Equal(t, NeverNoCluster, room.Never)
}
