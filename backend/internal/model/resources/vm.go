package resourcesModel

import (
	"fmt"
	"sort"
	"strconv"
	"strings"

	"k8s.io/apimachinery/pkg/api/resource"
)

// VMSizes are the sizes of vm devices: presets of their own with whole vCPUs, and their own frame and ceiling. A vm has
// no custom size either.
type VMSizes struct {
	// Presets in ascending order of memory.
	Presets       []Preset
	DefaultPreset string
	// Frame is the most a vm gets without an approval; Ceiling the most any approval may give.
	Frame, Ceiling             Amount
	FrameBlocks, CeilingBlocks int
}

// The owner's rule is one core to 2 GiB.
const (
	DefaultVMPresets       = "vm-small=1/2Gi,vm-medium=2/4Gi,vm-large=4/8Gi,vm-max=8/16Gi"
	DefaultVMPreset        = "vm-medium"
	DefaultVMFramePreset   = "vm-large"
	DefaultVMCeilingPreset = "vm-max"
)

// ParseVMSizes reads the settings in the form they are configured: the presets as "id=vcpus/memory" (whole vCPUs, a
// Kubernetes quantity of memory) separated by commas, and the ids of the default, frame and ceiling presets. block is the
// platform's unit of a device size, in which a vm is counted like any device.
func ParseVMSizes(presets, defaultPreset, framePreset, ceilingPreset string, block Amount) (VMSizes, error) {
	sizes := VMSizes{DefaultPreset: strings.TrimSpace(defaultPreset)}
	seen := map[string]bool{}
	for _, item := range strings.Split(presets, ",") {
		item = strings.TrimSpace(item)
		if item == "" {
			continue
		}
		id, value, ok := strings.Cut(item, "=")
		id = strings.TrimSpace(id)
		cpu, memory, split := strings.Cut(value, "/")
		cores, cpuErr := strconv.Atoi(strings.TrimSpace(cpu))
		q, err := resource.ParseQuantity(strings.TrimSpace(memory))
		if !ok || !split || id == "" || seen[id] || cpuErr != nil || cores <= 0 || err != nil || q.Sign() <= 0 {
			return VMSizes{}, fmt.Errorf("vm preset %q: want a unique id=vcpus/memory", item)
		}
		seen[id] = true
		preset := Preset{ID: id, Amount: Amount{CPUMillicores: int64(cores) * 1000, MemoryBytes: q.Value()}}
		if block.MemoryBytes > 0 {
			preset.Blocks = int((q.Value() + block.MemoryBytes - 1) / block.MemoryBytes)
		}
		sizes.Presets = append(sizes.Presets, preset)
	}
	sort.SliceStable(sizes.Presets, func(i, j int) bool { return sizes.Presets[i].MemoryBytes < sizes.Presets[j].MemoryBytes })
	if _, ok := sizes.Preset(sizes.DefaultPreset); !ok {
		return VMSizes{}, fmt.Errorf("the default vm preset %q is not among the presets", defaultPreset)
	}
	frame, ok := sizes.Preset(strings.TrimSpace(framePreset))
	if !ok {
		return VMSizes{}, fmt.Errorf("the vm frame preset %q is not among the presets", framePreset)
	}
	ceiling, ok := sizes.Preset(strings.TrimSpace(ceilingPreset))
	if !ok {
		return VMSizes{}, fmt.Errorf("the vm ceiling preset %q is not among the presets", ceilingPreset)
	}
	sizes.Frame, sizes.FrameBlocks, sizes.Ceiling, sizes.CeilingBlocks = frame.Amount, frame.Blocks, ceiling.Amount, ceiling.Blocks
	if !frame.Within(ceiling.Amount) {
		return VMSizes{}, fmt.Errorf("the vm ceiling is below the frame")
	}
	for _, preset := range sizes.Presets {
		if !preset.Within(ceiling.Amount) {
			return VMSizes{}, fmt.Errorf("vm preset %q is above the ceiling", preset.ID)
		}
	}
	return sizes, nil
}

// Preset finds a vm preset by id.
func (s VMSizes) Preset(id string) (Preset, bool) {
	for _, preset := range s.Presets {
		if preset.ID == id {
			return preset, true
		}
	}
	return Preset{}, false
}

// presetOf is the vm preset of exactly the amount.
func (s VMSizes) presetOf(a Amount) (Preset, bool) {
	for _, preset := range s.Presets {
		if preset.Amount == a {
			return preset, true
		}
	}
	return Preset{}, false
}
