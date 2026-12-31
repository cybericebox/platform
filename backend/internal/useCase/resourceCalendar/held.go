package resourceCalendarUseCase

import (
	"context"
	calModel "github.com/cybericebox/platform/backend/internal/model/resourceCalendar"
	"github.com/gofrs/uuid"
	"sort"
	"time"
)

// Outstanding runtime without a covering reservation cannot become free room
// at a calendar boundary, cancellation or telemetry outage. It is taken out of
// what is free now; it does not stop anyone whose lab still fits next to it.
// Logical retained quota remains separate and need not disappear when a
// compute window ends.
//
// heldNow is what each event holds now. A start of unknown size is listed in unknown.
type heldNow struct {
	compute map[uuid.UUID]Amount
	unknown map[uuid.UUID]bool
	storage map[uuid.UUID]int64
}

func (u *ResourceCalendarUseCase) readHeld(ctx context.Context, s Store, now time.Time) (heldNow, error) {
	out := heldNow{compute: map[uuid.UUID]Amount{}, unknown: map[uuid.UUID]bool{}, storage: map[uuid.UUID]int64{}}
	if u.usage == nil {
		return out, nil
	}
	usage, err := u.usage.Usage(ctx, now)
	if err != nil {
		return out, platformErr(err, "Failed to read held allocations")
	}
	for id, amount := range usage.ByEvent {
		if amount != (Amount{}) {
			out.compute[id] = amount
		}
	}
	for id, budget := range usage.StorageByEvent {
		out.storage[id] = budget.SnapshotQuotaBytes
	}
	for id, unknown := range usage.UnaccountedByEvent {
		if unknown {
			out.unknown[id] = true
		}
	}
	// Event previews are durable held resources too, including expired labs
	// whose native deletion has not yet been confirmed.
	holds, err := s.ActiveHolds(ctx, now)
	if err != nil {
		return out, err
	}
	for _, h := range holds {
		if h.EventID != nil {
			out.compute[*h.EventID] = out.compute[*h.EventID].Add(h.Size)
		}
	}
	return out, nil
}

// coveredNow is the room a reservation stands for at this moment.
func coveredNow(r *calModel.Reservation, now time.Time) Amount {
	if r == nil || !r.Active() || !r.Window.Contains(now) || r.PlacedTeams() == 0 || len(r.Placement) == 0 {
		return Amount{}
	}
	return r.PlacedSize()
}

// uncoveredHeld sums what the events other than skip hold now outside their reservations. A start of unknown
// size counts as the declared maximum of its event; the request is refused only when even that is not known.
func (u *ResourceCalendarUseCase) uncoveredHeld(ctx context.Context, s Store, now time.Time, skip uuid.UUID) (Amount, error) {
	held, err := u.readHeld(ctx, s, now)
	if err != nil {
		return Amount{}, err
	}
	ids := map[uuid.UUID]bool{}
	for id := range held.compute {
		ids[id] = true
	}
	for id := range held.unknown {
		ids[id] = true
	}
	var total Amount
	for id := range ids {
		if id == skip {
			continue
		}
		r, err := s.GetEventReservation(ctx, id)
		if err != nil {
			if !notFound(err) {
				return Amount{}, platformErr(err, "Failed to read the event reservation")
			}
			r = nil
		}
		compute, covered := held.compute[id], coveredNow(r, now)
		if held.unknown[id] && covered == (Amount{}) {
			declared, err := u.declaredSize(ctx, id, r)
			if err != nil {
				return Amount{}, err
			}
			compute = compute.Max(declared)
		}
		total = total.Add(Amount{
			CPUMillicores: max(compute.CPUMillicores-covered.CPUMillicores, 0),
			MemoryBytes:   max(compute.MemoryBytes-covered.MemoryBytes, 0),
		})
	}
	return total, nil
}

// requireOwnHeld keeps a saved reservation large and current enough for what its own event already holds.
func (u *ResourceCalendarUseCase) requireOwnHeld(ctx context.Context, s Store, now time.Time, r *calModel.Reservation) error {
	held, err := u.readHeld(ctx, s, now)
	if err != nil {
		return err
	}
	id := *r.EventID
	compute, storage := held.compute[id], held.storage[id]
	if compute == (Amount{}) && storage == 0 && !held.unknown[id] {
		return nil
	}
	if !r.Active() || storage > r.SizeSnapshotQuotaBytes || !compute.Within(r.PlacedSize()) ||
		((compute != (Amount{}) || held.unknown[id]) && coveredNow(r, now) == (Amount{})) {
		return calModel.ErrNotEnoughReserved.Err()
	}
	return nil
}

// declaredSize is the most the labs of an event may take: what was reserved for it, else its plan.
func (u *ResourceCalendarUseCase) declaredSize(ctx context.Context, event uuid.UUID, r *calModel.Reservation) (Amount, error) {
	if r != nil && r.Size != (Amount{}) {
		return r.Size, nil
	}
	if u.planner != nil {
		need, err := u.planner.ReservationNeed(ctx, event)
		if err == nil {
			teams := int64(max(need.Teams, 1))
			size := Amount{CPUMillicores: need.PerTeam.CPUMillicores * teams, MemoryBytes: need.PerTeam.MemoryBytes * teams}
			if size != (Amount{}) {
				return size, nil
			}
		}
	}
	return Amount{}, calModel.ErrNotEnoughReserved.Err()
}

// occupy takes held room out of the agents, the largest first, so that placement does not give it away.
func occupy(agents []calModel.Agent, held Amount) []calModel.Agent {
	out := append([]calModel.Agent(nil), agents...)
	order := make([]int, len(out))
	for i := range order {
		order[i] = i
	}
	sort.SliceStable(order, func(i, j int) bool {
		return out[order[i]].Capacity.CPUMillicores > out[order[j]].Capacity.CPUMillicores
	})
	for _, i := range order {
		c := &out[i].Capacity
		cpu, memory := min(held.CPUMillicores, c.CPUMillicores), min(held.MemoryBytes, c.MemoryBytes)
		c.CPUMillicores, c.MemoryBytes = c.CPUMillicores-cpu, c.MemoryBytes-memory
		held.CPUMillicores, held.MemoryBytes = held.CPUMillicores-cpu, held.MemoryBytes-memory
	}
	return out
}
