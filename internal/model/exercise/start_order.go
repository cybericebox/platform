package exerciseModel

import "github.com/gofrs/uuid"

// MaxStartAfter is the most devices one device may be started after.
const MaxStartAfter = 8

// Why a start order is refused (the context reason of ErrStartOrderInvalid).
const (
	startOrderNotNode  = "not_node"
	startOrderTooMany  = "too_many"
	startOrderSelf     = "self"
	startOrderUnknown  = "unknown"
	startOrderRepeated = "repeated"
	startOrderCycle    = "cycle"
)

// startOrderFailures checks "this device starts after those": only nodes wait and are waited for, a device never waits for
// itself, directly or through others, and for at most MaxStartAfter. A draft saves whatever it holds.
func (t Topology) startOrderFailures(f *failures, byID map[uuid.UUID]Device) {
	refuse := func(device Device, reason string) {
		f.add(ErrStartOrderInvalid.WithPublicContext("device", device.Name).
			WithPublicContext("field", "start_after").
			WithPublicContext("reason", reason).
			Err())
	}
	for _, device := range t.Devices {
		if len(device.StartAfter) == 0 {
			continue
		}
		if !device.Type.IsNode() {
			refuse(device, startOrderNotNode)
			continue
		}
		if len(device.StartAfter) > MaxStartAfter {
			refuse(device, startOrderTooMany)
		}
		seen := map[uuid.UUID]bool{}
		for _, id := range device.StartAfter {
			other, ok := byID[id]
			switch {
			case id == device.ID:
				refuse(device, startOrderSelf)
			case !ok:
				refuse(device, startOrderUnknown)
			case !other.Type.IsNode():
				refuse(device, startOrderNotNode)
			case seen[id]:
				refuse(device, startOrderRepeated)
			}
			seen[id] = true
		}
	}
	if device, ok := t.startOrderCycle(byID); ok {
		refuse(device, startOrderCycle)
	}
}

// startOrderCycle is the first device (in topology order) that waits for itself through others.
func (t Topology) startOrderCycle(byID map[uuid.UUID]Device) (Device, bool) {
	for _, start := range t.Devices {
		seen := map[uuid.UUID]bool{}
		queue := []uuid.UUID{start.ID}
		for len(queue) > 0 {
			current := queue[0]
			queue = queue[1:]
			for _, next := range byID[current].StartAfter {
				if next == current {
					continue // reported as waiting for itself
				}
				if next == start.ID {
					return start, true
				}
				if !seen[next] {
					seen[next] = true
					queue = append(queue, next)
				}
			}
		}
	}
	return Device{}, false
}
