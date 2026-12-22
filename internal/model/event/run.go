package eventModel

import (
	"time"
)

// The start by the button (docs/internal-docs platform/specs event-redesign-plan.md, «Starting»). The arithmetic is here,
// the clock is the caller's: the use case passes the clock of the DATABASE, never the one of the process.

// CancelWindow is how much time must be left before T0 for the press to be taken back.
const CancelWindow = time.Second

// PressOptions says what the press does with the end of the event or part.
type PressOptions struct {
	// KeepEnd keeps the end time; the default keeps the duration (the end moves with the start).
	KeepEnd bool
}

// RunWindow is the start and the end of what is started (an event or a part) with the plan kept by a press.
type RunWindow struct {
	StartMode        StartMode
	StartAt          time.Time
	EndAt            *time.Time
	StartedAt        *time.Time
	PlannedStartAt   *time.Time
	PlannedEndAt     *time.Time
	CountdownSeconds int
}

// Pressed says the button has been pressed.
func (w RunWindow) Pressed() bool { return w.StartMode == StartByButton && w.StartedAt != nil }

// PressResult is the window after a press and the shift it made.
type PressResult struct {
	Window RunWindow
	// T0 is the moment everything opens.
	T0 time.Time
	// Shift is how far the start moved (T0 minus the planned start); negative when the press is earlier than planned.
	Shift time.Duration
}

// PlanPress is the window after the button is pressed at dbNow: T0 = dbNow + the countdown overwrites the start, the plan
// is kept, and the end moves with the start (the duration is kept) or stays (KeepEnd). A window that is not in the button
// mode, already pressed, or whose end is not after T0 is refused.
func (w RunWindow) PlanPress(dbNow time.Time, opts PressOptions) (PressResult, error) {
	if w.StartMode != StartByButton || w.StartedAt != nil {
		return PressResult{}, ErrEventRunNotPressable.Err()
	}
	t0 := micro(dbNow.Add(time.Duration(w.CountdownSeconds) * time.Second))
	next := w
	planned, plannedEnd := w.StartAt, w.EndAt
	next.StartedAt, next.PlannedStartAt, next.PlannedEndAt = &t0, &planned, plannedEnd
	next.StartAt = t0
	if w.EndAt != nil && !opts.KeepEnd {
		end := micro(t0.Add(w.EndAt.Sub(w.StartAt)))
		next.EndAt = &end
	}
	if next.EndAt != nil && !next.EndAt.After(t0) {
		return PressResult{}, ErrEventRunEndBeforeStart.Err()
	}
	return PressResult{Window: next, T0: t0, Shift: t0.Sub(planned)}, nil
}

// PlanCancel is the window after the press is taken back: allowed only while more than CancelWindow is left before T0 by
// the same clock the use case writes with (the database also checks it in the statement).
func (w RunWindow) PlanCancel(dbNow time.Time) (RunWindow, error) {
	if !w.Pressed() {
		return RunWindow{}, ErrEventRunNotPressed.Err()
	}
	if w.StartedAt.Sub(dbNow) <= CancelWindow {
		return RunWindow{}, ErrEventRunCancelTooLate.Err()
	}
	next := w
	next.StartAt = *w.PlannedStartAt
	next.EndAt = w.PlannedEndAt
	next.StartedAt, next.PlannedStartAt, next.PlannedEndAt = nil, nil, nil
	return next, nil
}

// MaxExtendMinutes bounds one extension.
const MaxExtendMinutes = 720

// PlanExtend is the end moved later by minutes. A window that has no end, has ended already, or is asked for a length
// outside 1..MaxExtendMinutes is refused: what is over is not reopened.
func (w RunWindow) PlanExtend(dbNow time.Time, minutes int) (RunWindow, error) {
	if minutes < 1 || minutes > MaxExtendMinutes {
		return RunWindow{}, ErrEventRunExtendInvalid.Err()
	}
	if w.EndAt == nil || !w.EndAt.After(dbNow) {
		return RunWindow{}, ErrEventRunEnded.Err()
	}
	next := w
	end := micro(w.EndAt.Add(time.Duration(minutes) * time.Minute))
	next.EndAt = &end
	return next, nil
}

// RunWindow is the event as a start and an end for the start by the button; the end is the scheduled finish.
func (l Lifecycle) RunWindow() RunWindow {
	return RunWindow{StartMode: l.StartMode, StartAt: l.StartAt, EndAt: cloneTime(l.FinishAt), StartedAt: cloneTime(l.StartedAt),
		PlannedStartAt: cloneTime(l.PlannedStartAt), PlannedEndAt: cloneTime(l.PlannedFinishAt), CountdownSeconds: l.CountdownSeconds}
}

// WithRunWindow writes the window of a press, a cancel or an extension into the lifecycle. A withdrawal that the later
// end would pass moves by the same shift as the end, so the order publish < start < finish < withdraw holds; a manual
// finish that is not after the start is refused. The result must be a valid lifecycle.
func (l Lifecycle) WithRunWindow(w RunWindow) (Lifecycle, error) {
	next := l
	shift := time.Duration(0)
	if w.EndAt != nil && l.FinishAt != nil {
		shift = w.EndAt.Sub(*l.FinishAt)
	}
	next.StartAt, next.FinishAt = w.StartAt, cloneTime(w.EndAt)
	next.StartedAt, next.PlannedStartAt, next.PlannedFinishAt = cloneTime(w.StartedAt), cloneTime(w.PlannedStartAt), cloneTime(w.PlannedEndAt)
	if next.FinishAt != nil && next.WithdrawAt != nil && !next.WithdrawAt.After(*next.FinishAt) && shift > 0 {
		moved := next.WithdrawAt.Add(shift)
		next.WithdrawAt = &moved
	}
	if !next.valid() {
		return Lifecycle{}, ErrEventRunEndBeforeStart.Err()
	}
	return next, nil
}
