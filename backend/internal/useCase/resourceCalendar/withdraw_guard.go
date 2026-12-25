package resourceCalendarUseCase

import (
	"context"
	"errors"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventStandModel "github.com/cybericebox/platform/backend/internal/model/eventStand"
	calModel "github.com/cybericebox/platform/backend/internal/model/resourceCalendar"
)

// The window of an event's reservation (owner, 2026-10-31):
//   - it starts at least the lead before the event start (earlier is fine, later is not);
//   - it ends no earlier than the event ends (the tail after it is only the default) and no later than the
//     withdrawal of the event: the end of the window is the only point where the labs are deleted.

// minLead is the least time before the event start the window may start.
func (u *ResourceCalendarUseCase) minLead() time.Duration {
	return eventStandModel.PlanningLead + u.cfg.LeadMargin
}

// withdrawAt is the scheduled withdrawal of a configured event; nil when there is none.
func withdrawAt(e eventModel.Event) *time.Time {
	if !e.Lifecycle.Configured {
		return nil
	}
	return e.Lifecycle.WithdrawAt
}

func rfc3339(t time.Time) string { return t.UTC().Format(time.RFC3339) }

// requireWindowBounds refuses a window that starts too late, ends before the event or ends after its withdrawal.
func (u *ResourceCalendarUseCase) requireWindowBounds(e eventModel.Event, w calModel.Window) error {
	if !e.Lifecycle.Configured {
		return nil
	}
	if latest := e.Lifecycle.DeployAnchor().Add(-u.minLead()); w.Start.After(latest) {
		return calModel.ErrReservationStartTooLate.
			WithPublicContext("bound", rfc3339(latest)).WithPublicContext("requested", rfc3339(w.Start)).Err()
	}
	if finish := e.Lifecycle.EffectiveFinishAt(); finish != nil && w.End.Before(*finish) {
		return calModel.ErrReservationEndsBeforeEventEnd.
			WithPublicContext("bound", rfc3339(*finish)).WithPublicContext("requested", rfc3339(w.End)).Err()
	}
	if withdraw := withdrawAt(e); withdraw != nil && w.End.After(*withdraw) {
		return calModel.ErrReservationEndsAfterWithdraw.
			WithPublicContext("bound", rfc3339(*withdraw)).WithPublicContext("requested", rfc3339(w.End)).
			WithPublicContext("reservationEnd", rfc3339(w.End)).WithPublicContext("withdrawAt", rfc3339(*withdraw)).Err()
	}
	return nil
}

// requireReservationBounds is the same check for the window of a reservation of an event, found by id.
func (u *ResourceCalendarUseCase) requireReservationBounds(ctx context.Context, eventID uuid.UUID, w calModel.Window) error {
	e, err := u.eventsOf(ctx).GetByID(ctx, eventID)
	if err != nil {
		if notFound(err) {
			return nil
		}
		return platformErr(err, "Failed to get the event for its reservation")
	}
	return u.requireWindowBounds(e, w)
}

// EventReservationEnd tells when the window of the event's active reservation ends; found is false when the event
// has none.
func (u *ResourceCalendarUseCase) EventReservationEnd(ctx context.Context, eventID uuid.UUID) (time.Time, bool, error) {
	r, err := u.store.GetEventReservation(ctx, eventID)
	if err != nil {
		if notFound(err) {
			return time.Time{}, false, nil
		}
		return time.Time{}, false, platformErr(err, "Failed to read the event reservation")
	}
	return r.Window.End, true, nil
}

// ShortenEventReservation ends the event's reservation window at newEnd when it ends later (the event is withdrawn
// earlier than the window ends): the labs under it are stopped and deleted at the new end. It reports the old end,
// or the zero time when nothing changed (no reservation, or it already ends by newEnd). The sizes are not touched.
func (u *ResourceCalendarUseCase) ShortenEventReservation(ctx context.Context, eventID uuid.UUID, newEnd time.Time, by uuid.UUID) (oldEnd time.Time, err error) {
	current, found, err := u.EventReservationEnd(ctx, eventID)
	if err != nil || !found || !current.After(newEnd) {
		return time.Time{}, err
	}
	if _, err = u.SetEventResourceReservation(ctx, eventID, EventReservationInput{WindowEnd: &newEnd, ForceShrink: true}, by); err != nil {
		return time.Time{}, err
	}
	return current, nil
}

// ErrCalendarBusy: the calendar lock was not free within the wait the caller allows; nothing was written.
var ErrCalendarBusy = errors.New("the resource calendar is busy")

// RunLockWait is how long a start of an event waits for the calendar lock before it gives up.
const RunLockWait = 3 * time.Second

// fitWindow is the window the reservation of the event needs for the schedule: the start never later than the lead before
// the deploy anchor, the end never before the finish (plus the tail the reservation has) and never after the withdrawal.
// It only widens a window: a start that comes back to the plan (a cancelled press) leaves the wider window as it is.
// found is false when the event has no reservation.
func (u *ResourceCalendarUseCase) fitWindow(ctx context.Context, eventID uuid.UUID, lifecycle *eventModel.Lifecycle) (start, end time.Time, changed, found bool, err error) {
	r, err := u.store.GetEventReservation(ctx, eventID)
	if err != nil {
		if notFound(err) {
			return time.Time{}, time.Time{}, false, false, nil
		}
		return time.Time{}, time.Time{}, false, false, platformErr(err, "Failed to read the event reservation")
	}
	e, err := u.eventsOf(ctx).GetByID(ctx, eventID)
	if err != nil {
		if notFound(err) {
			return time.Time{}, time.Time{}, false, false, eventModel.ErrEventNotFound.Err()
		}
		return time.Time{}, time.Time{}, false, false, platformErr(err, "Failed to get the event for its reservation")
	}
	if lifecycle != nil {
		e.Lifecycle = *lifecycle
	}
	if !e.Lifecycle.Configured {
		return time.Time{}, time.Time{}, false, true, nil
	}
	start, end = r.Window.Start, r.Window.End
	if latest := e.Lifecycle.DeployAnchor().Add(-u.minLead()); start.After(latest) {
		start = latest
	}
	if finish := e.Lifecycle.EffectiveFinishAt(); finish != nil && end.Before(*finish) {
		end = finish.Add(r.TailGap)
		if withdraw := withdrawAt(e); withdraw != nil && end.After(*withdraw) {
			end = *withdraw
		}
	}
	return start, end, !start.Equal(r.Window.Start) || !end.Equal(r.Window.End), true, nil
}

// FitEventReservation moves the window of the event's reservation just far enough for the schedule the event has now.
// Nothing moves when the window already fits; the size is not touched. It reports whether the window changed. A window
// that does not fit the agents is refused (ErrReservationConflict).
func (u *ResourceCalendarUseCase) FitEventReservation(ctx context.Context, eventID uuid.UUID, by uuid.UUID) (bool, error) {
	start, end, changed, found, err := u.fitWindow(ctx, eventID, nil)
	if err != nil || !found || !changed {
		return false, err
	}
	if _, err = u.SetEventResourceReservation(ctx, eventID, EventReservationInput{WindowStart: &start, WindowEnd: &end}, by); err != nil {
		return false, err
	}
	return true, nil
}

// CheckEventReservationFit says, without saving anything, whether the reservation could follow the schedule the event is
// about to have (lifecycle). ErrReservationConflict when it does not fit. It reads; it takes no lock.
func (u *ResourceCalendarUseCase) CheckEventReservationFit(ctx context.Context, eventID uuid.UUID, lifecycle eventModel.Lifecycle, by uuid.UUID) error {
	start, end, changed, found, err := u.fitWindow(ctx, eventID, &lifecycle)
	if err != nil || !found || !changed {
		return err
	}
	_, err = u.SetEventResourceReservation(ctx, eventID, EventReservationInput{WindowStart: &start, WindowEnd: &end, DryRun: true, Lifecycle: &lifecycle}, by)
	return err
}

// RunWithReservation is the one transaction of a start or an extension that moves the reservation window: the calendar
// lock first (the order of every calendar decision, then the rows of the event), the room check, the window saved, and
// write, the caller's guarded write of the run on the SAME transaction (tx is its handle). If the room is gone, or write
// fails (a lost race), nothing of it is written. The lock is waited for at most RunLockWait, once more after a first
// timeout; then ErrCalendarBusy. Anything that talks to the laboratory (the push of the parts) happens after the commit.
// handled is false when the window needs no change or the event has no reservation: the caller writes the run alone.
func (u *ResourceCalendarUseCase) RunWithReservation(ctx context.Context, eventID uuid.UUID, lifecycle eventModel.Lifecycle, by uuid.UUID, write func(ctx context.Context, tx any) error) (bool, error) {
	start, end, changed, found, err := u.fitWindow(ctx, eventID, &lifecycle)
	if err != nil || !found || !changed {
		return false, err
	}
	in := EventReservationInput{WindowStart: &start, WindowEnd: &end, Lifecycle: &lifecycle, LockWait: RunLockWait, OnSaved: write}
	for attempt := 0; ; attempt++ {
		_, err = u.SetEventResourceReservation(ctx, eventID, in, by)
		if errors.Is(err, ErrCalendarBusy) && attempt == 0 {
			continue
		}
		return true, err
	}
}

// eventsOf reads the events through the unit of work of ctx when there is one.
func (u *ResourceCalendarUseCase) eventsOf(ctx context.Context) EventSource {
	if q, ok := postgres.QueriesOfTransaction(ctx); ok {
		return eventRepo.New(q)
	}
	return u.events
}
