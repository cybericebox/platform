package resourcesModel

import (
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
)

var outsideTime = time.Date(2026, 12, 24, 0, 0, 0, 0, time.UTC)

func TestVMSizes(t *testing.T) {
	p := DefaultPolicy()
	vm := func(preset string) exerciseModel.Device {
		return exerciseModel.Device{ID: uuid.Must(uuid.NewV7()), Name: "srv", Type: exerciseModel.DeviceTypeNode, Profile: exerciseModel.NodeProfileVM, ResourcePreset: preset}
	}
	const gi = int64(1) << 30
	assert.Equal(t, Amount{CPUMillicores: 2000, MemoryBytes: 4 * gi}, p.Resolve(vm("")), "a vm that picked none")
	assert.Equal(t, &exerciseModel.DeviceResources{CPURequest: "4", CPULimit: "4", MemoryRequest: "8Gi", MemoryLimit: "8Gi"}, p.Explicit(vm("vm-large")), "no burst, no overcommit")
	assert.False(t, p.InvalidPreset(vm("vm-small")))
	assert.True(t, p.InvalidPreset(vm("large")), "a container size is not a vm size")

	variants := []exerciseModel.Variant{{Topology: exerciseModel.Topology{Devices: []exerciseModel.Device{vm("vm-large"), vm("vm-max")}}}}
	outside := p.OutsideFrame(variants)
	require.Len(t, outside, 1, "4 CPU and 8 GiB need no approval")
	assert.Equal(t, Amount{CPUMillicores: 8000, MemoryBytes: 16 * gi}, outside[0].Amount)
	assert.Equal(t, 512, outside[0].Blocks)
	assert.True(t, outside[0].VM)
	assert.False(t, outside[0].AboveCeiling)

	// The request can be approved as it is.
	request, err := NewElevation(uuid.Must(uuid.NewV7()), uuid.NullUUID{}, "windows domain", p.NeedsElevation(variants, nil), uuid.NullUUID{}, outsideTime)
	require.NoError(t, err)
	require.NoError(t, request.Approve(nil, p, uuid.Nil, "", outsideTime))
	assert.True(t, Covered(outside[0], request.Approved))

	// Containers keep their own limits.
	assert.Equal(t, Amount{CPUMillicores: 250, MemoryBytes: gi}, p.Frame)
	assert.Equal(t, Amount{CPUMillicores: 1000, MemoryBytes: 4 * gi}, p.Ceiling)
}

func TestVMSizeCountsItsOverhead(t *testing.T) {
	p := DefaultPolicy()
	p.Overheads = NewProfileOverheads()
	p.Overheads.Set(uuid.Must(uuid.NewV7()), map[exerciseModel.NodeProfile]Amount{exerciseModel.NodeProfileVM: {CPUMillicores: 100, MemoryBytes: 256 << 20}})
	topology := exerciseModel.Topology{Devices: []exerciseModel.Device{{Type: exerciseModel.DeviceTypeNode, Profile: exerciseModel.NodeProfileVM, ResourcePreset: "vm-large"}}}
	usage := p.Devices(topology)
	require.Len(t, usage, 1)
	assert.Equal(t, Amount{CPUMillicores: 4100, MemoryBytes: 8<<30 + 256<<20}, usage[0].Amount, "what is planned and counted against quotas")
	assert.Equal(t, Amount{CPUMillicores: 4000, MemoryBytes: 8 << 30}, usage[0].Size, "what a device maximum is compared with")
	assert.Empty(t, p.OutsideFrame([]exerciseModel.Variant{{Topology: topology}}), "the overhead does not push a size over the frame")
}

func TestParseVMSizesRefusesWhatDoesNotAgree(t *testing.T) {
	block := Amount{MemoryBytes: 32 << 20}
	for name, in := range map[string][4]string{
		"no cpu":              {"a=2Gi", "a", "a", "a"},
		"a part of a core":    {"a=0.5/2Gi", "a", "a", "a"},
		"unknown default":     {"a=1/2Gi", "b", "a", "a"},
		"above the ceiling":   {"a=1/2Gi,b=2/4Gi", "a", "a", "a"},
		"ceiling below frame": {"a=1/2Gi,b=2/4Gi", "a", "b", "a"},
	} {
		_, err := ParseVMSizes(in[0], in[1], in[2], in[3], block)
		assert.Error(t, err, name)
	}
}
