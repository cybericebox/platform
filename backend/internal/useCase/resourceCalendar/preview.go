package resourceCalendarUseCase

import (
	"context"
	"slices"
	"sort"
	"time"

	"github.com/gofrs/uuid"

	calModel "github.com/cybericebox/platform/backend/internal/model/resourceCalendar"
)

// RequestRoomView says whether the calendar holds a change request as it is asked. From and To are the window the
// reservation would have; Missing and UnplacedTeams the most that lacks at once; Overlaps the other reservations of
// the times that lack.
type RequestRoomView struct {
	Fits          bool
	UnplacedTeams int
	Missing       Amount
	From, To      time.Time
	Overlaps      []RequestOverlapView
}

// RequestOverlapView is another reservation that takes room at the same time.
type RequestOverlapView struct {
	EventID   *uuid.UUID
	EventName string
	From, To  time.Time
	Size      Amount
}

// GetResourceChangeRequest is one change request with the reservation as it is now.
func (u *ResourceCalendarUseCase) GetResourceChangeRequest(ctx context.Context, id uuid.UUID) (ChangeRequestView, error) {
	c, err := u.store.GetChangeRequest(ctx, id)
	if err != nil {
		if notFound(err) {
			return ChangeRequestView{}, calModel.ErrChangeRequestNotFound.Err()
		}
		return ChangeRequestView{}, platformErr(err, "Failed to read the change request")
	}
	labels, err := u.store.Labels(ctx, []uuid.UUID{c.ReservationID})
	if err != nil {
		return ChangeRequestView{}, platformErr(err, "Failed to read the name of the event")
	}
	label := labels[c.ReservationID]
	return u.changeView(ctx, calModel.NamedChangeRequest{ChangeRequest: *c, EventName: label.EventName, EventTag: label.EventTag}), nil
}

// PreviewResourceChanges tries the waiting requests among ids on the calendar as an approval would, each alone, and
// saves nothing. A request that is decided, has no reservation any more or cannot be applied has no answer, and none
// has one while no agent is used: there is nothing to measure against.
func (u *ResourceCalendarUseCase) PreviewResourceChanges(ctx context.Context, ids []uuid.UUID) (map[uuid.UUID]RequestRoomView, error) {
	out := map[uuid.UUID]RequestRoomView{}
	if len(ids) == 0 {
		return out, nil
	}
	now := u.now().UTC()
	states, err := u.agentStates(ctx, now)
	if err != nil {
		return nil, err
	}
	if len(usedAgents(states)) == 0 {
		return out, nil
	}
	settings, err := u.store.Settings(ctx)
	if err != nil {
		return nil, platformErr(err, "Failed to read the calendar settings")
	}
	for _, id := range ids {
		c, err := u.store.GetChangeRequest(ctx, id)
		if err != nil {
			if notFound(err) {
				continue
			}
			return nil, platformErr(err, "Failed to read the change request")
		}
		if c.Status != calModel.ChangePending {
			continue
		}
		stored, err := u.store.GetReservation(ctx, c.ReservationID)
		if err != nil || !stored.Active() {
			continue
		}
		// The try moves the teams of a copy: the reservation itself is not touched.
		r := *stored
		r.Placement = slices.Clone(stored.Placement)
		if u.applyChange(&r, *c, now) != nil {
			continue
		}
		room, err := u.tryRoom(ctx, &r, states, settings.TestPool, now)
		if err != nil {
			return nil, err
		}
		out[id] = room
	}
	return out, nil
}

func (u *ResourceCalendarUseCase) tryRoom(ctx context.Context, r *calModel.Reservation, states []agentState, pool Amount, now time.Time) (RequestRoomView, error) {
	_, conflicts, covered, err := u.placeAndCheck(ctx, u.store, r, true, states, pool, Amount{}, now)
	if err != nil {
		return RequestRoomView{}, err
	}
	room := RequestRoomView{Fits: covered, UnplacedTeams: r.Unplaced, From: r.Window.Start, To: r.Window.End, Overlaps: []RequestOverlapView{}}
	if covered {
		return room, nil
	}
	involved := map[uuid.UUID]bool{}
	for _, c := range conflicts {
		room.Missing.CPUMillicores = max(room.Missing.CPUMillicores, c.Short.CPUMillicores)
		room.Missing.MemoryBytes = max(room.Missing.MemoryBytes, c.Short.MemoryBytes)
		for _, id := range c.ReservationIDs {
			involved[id] = true
		}
	}
	all, err := u.store.ListInWindow(ctx, r.Window)
	if err != nil {
		return RequestRoomView{}, platformErr(err, "Failed to read the reservations of the window")
	}
	// Teams without an agent name no conflict of their own: then every reservation of the window takes the room.
	var rivals []*calModel.Reservation
	for _, other := range all {
		if other.ID != r.ID && other.Active() && (len(involved) == 0 || involved[other.ID]) {
			rivals = append(rivals, other)
		}
	}
	ids := make([]uuid.UUID, 0, len(rivals))
	for _, other := range rivals {
		ids = append(ids, other.ID)
	}
	labels, err := u.store.Labels(ctx, ids)
	if err != nil {
		return RequestRoomView{}, platformErr(err, "Failed to read the names of the events")
	}
	sort.Slice(rivals, func(i, j int) bool { return rivals[i].Window.Start.Before(rivals[j].Window.Start) })
	for _, other := range rivals {
		room.Overlaps = append(room.Overlaps, RequestOverlapView{
			EventID: other.EventID, EventName: labels[other.ID].EventName, From: other.Window.Start, To: other.Window.End, Size: other.Size,
		})
	}
	return room, nil
}
