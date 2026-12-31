package eventModel

import "time"

// JoinPolicy determines when registration is allowed. Registration itself
// stays in EventConfig and determines whether the join is open or moderated.
type JoinPolicy int16

const (
	JoinPolicyLockedAtStart JoinPolicy = iota
	JoinPolicyRolling
)

func (v JoinPolicy) valid() bool { return v == JoinPolicyLockedAtStart || v == JoinPolicyRolling }

// LifecycleStatus is always derived; it is never persisted as mutable state.
type LifecycleStatus int16

const (
	LifecycleNotPublished LifecycleStatus = iota
	LifecyclePublished
	LifecycleStarted
	LifecycleFinished
	LifecycleWithdrawn
)

// Lifecycle is the timing and behavior part of an event. FinishAt ends participant runtime;
// optional WithdrawAt later removes public visibility. Without a scheduled finish, the event
// runs until a manager sets ManualFinishAt.
type Lifecycle struct {
	Configured bool // false until a manager explicitly schedules publication
	JoinPolicy JoinPolicy

	PublishAt time.Time
	// PublishHeld: publication by schedule waits, something required of the event is missing. It is set and cleared by
	// the publication gate only; a held event is not published whatever PublishAt says.
	PublishHeld bool
	// PublishUnchecked: the schedule came with a copy and nobody has saved it yet; it keeps the publication held.
	PublishUnchecked bool
	StartAt          time.Time
	FinishAt         *time.Time
	WithdrawAt       *time.Time

	ManualFinishAt *time.Time

	// StartMode is how the event starts: on the schedule (StartAt), or when the organizer presses the button. In the
	// button mode StartAt is only the plan until the press; the press writes the real start over it (see PlanPress),
	// keeps the plan in PlannedStartAt / PlannedFinishAt and sets StartedAt. Before the press the event never starts.
	StartMode StartMode
	// StartedAt is the real start the button gave (T0; in the future during the countdown); nil: not pressed.
	StartedAt        *time.Time
	PlannedStartAt   *time.Time
	PlannedFinishAt  *time.Time
	CountdownSeconds int
	// ReadyBy is the moment the machines must be ready (the anchor of the deploy and of the reservation); nil: the start.
	ReadyBy *time.Time
}

// StartMode says how the event (or a part) starts.
type StartMode int16

const (
	// StartBySchedule: at the planned time, by itself.
	StartBySchedule StartMode = iota
	// StartByButton: when the organizer presses the button; never by itself.
	StartByButton
)

// Valid reports a known mode.
func (m StartMode) Valid() bool { return m == StartBySchedule || m == StartByButton }

// DefaultCountdownSeconds is the countdown of a start by the button unless the organizer sets another.
const DefaultCountdownSeconds = 10

// MaxCountdownSeconds bounds the countdown.
const MaxCountdownSeconds = 120

func NewLifecycle(joinPolicy JoinPolicy, publishAt, startAt time.Time,
	finishAt, withdrawAt, manualFinishAt *time.Time,
) (Lifecycle, error) {
	lifecycle := Lifecycle{
		Configured:     true,
		JoinPolicy:     joinPolicy,
		PublishAt:      publishAt,
		StartAt:        startAt,
		FinishAt:       cloneTime(finishAt),
		WithdrawAt:     cloneTime(withdrawAt),
		ManualFinishAt: cloneTime(manualFinishAt),
	}
	if !lifecycle.valid() {
		return Lifecycle{}, ErrEventLifecycleInvalid.Err()
	}
	return lifecycle, nil
}

// NewLifecycleWithRun validates a lifecycle that already carries the start by the button.
func NewLifecycleWithRun(l Lifecycle) (Lifecycle, error) {
	l.Configured = true
	if !l.Pressed() && l.ReadyBy != nil && l.ReadyBy.After(l.StartAt) {
		return Lifecycle{}, ErrEventLifecycleInvalid.Err()
	}
	if !l.valid() {
		return Lifecycle{}, ErrEventLifecycleInvalid.Err()
	}
	return l, nil
}

func (l Lifecycle) valid() bool {
	if !l.StartMode.Valid() || l.CountdownSeconds < 0 || l.CountdownSeconds > MaxCountdownSeconds ||
		(l.StartMode == StartBySchedule && (l.StartedAt != nil || l.PlannedStartAt != nil)) ||
		(l.StartedAt == nil) != (l.PlannedStartAt == nil) {
		return false
	}
	if !l.JoinPolicy.valid() || l.PublishAt.IsZero() || l.StartAt.IsZero() || l.StartAt.Before(l.PublishAt) {
		return false
	}

	if l.FinishAt != nil && !l.FinishAt.After(l.StartAt) {
		return false
	}
	if l.WithdrawAt != nil && (l.FinishAt == nil || l.WithdrawAt.Before(*l.FinishAt)) {
		return false
	}
	return l.validManualFinish(l.WithdrawAt)
}

func (l Lifecycle) validManualFinish(withdrawAt *time.Time) bool {
	if l.ManualFinishAt == nil {
		return true
	}
	if l.ManualFinishAt.Before(l.StartAt) {
		return false
	}
	return withdrawAt == nil || l.ManualFinishAt.Before(*withdrawAt)
}

// OpenToParticipants says that the site of the event is there for its visitors and participants. Not published yet, held
// back or withdrawn, the event is known to its staff only.
func (s LifecycleStatus) OpenToParticipants() bool {
	return s != LifecycleNotPublished && s != LifecycleWithdrawn
}

// Status determines the public lifecycle state at a moment in time. A
// scheduled withdrawal dominates every earlier state; a manual finish takes
// effect immediately but does not erase the scheduled withdrawal.
func (l Lifecycle) Status(now time.Time) LifecycleStatus {
	if !l.Configured {
		return LifecycleNotPublished
	}
	if l.WithdrawAt != nil && !now.Before(*l.WithdrawAt) {
		return LifecycleWithdrawn
	}
	if now.Before(l.PublishAt) || l.PublishHeld {
		return LifecycleNotPublished
	}
	finished := (l.ManualFinishAt != nil && !now.Before(*l.ManualFinishAt)) ||
		(l.FinishAt != nil && !now.Before(*l.FinishAt))
	if !l.begun(now) {
		// An event that was never started by the button and whose planned end has passed is over.
		if l.StartMode == StartByButton && l.StartedAt == nil && finished {
			return LifecycleFinished
		}
		return LifecyclePublished
	}
	if finished {
		return LifecycleFinished
	}
	return LifecycleStarted
}

// Published says that the publication has happened: the moment has come and nothing holds it.
func (l Lifecycle) Published(now time.Time) bool {
	return l.Configured && !l.PublishHeld && !now.Before(l.PublishAt)
}

// EffectiveFinishAt is the actual point at which participant runtime ends.
// A permanent event has no scheduled finish until a manager finishes it, and
// a manual finish can end a scheduled event earlier than its configured end.
func (l Lifecycle) EffectiveFinishAt() *time.Time {
	if !l.Configured {
		return nil
	}
	if l.FinishAt == nil {
		return cloneTime(l.ManualFinishAt)
	}
	if l.ManualFinishAt == nil || !l.ManualFinishAt.Before(*l.FinishAt) {
		return cloneTime(l.FinishAt)
	}
	return cloneTime(l.ManualFinishAt)
}

// FinishNow is the lifecycle of a running event finished by hand at now (the clock of the database). The scheduled finish
// stays; the effective one is this moment. An event that is over is ErrEventRunEnded, one that does not run (not published,
// before the start, withdrawn) is ErrEventRunNotRunning.
func (l Lifecycle) FinishNow(now time.Time) (Lifecycle, error) {
	switch l.Status(now) {
	case LifecycleStarted:
	case LifecycleFinished:
		return Lifecycle{}, ErrEventRunEnded.Err()
	default:
		return Lifecycle{}, ErrEventRunNotRunning.Err()
	}
	at := micro(now)
	l.ManualFinishAt = &at
	if !l.valid() {
		return Lifecycle{}, ErrEventLifecycleInvalid.Err()
	}
	return l, nil
}

// HasStarted reports whether the event start has been reached. It stays true
// after finish and withdrawal; an unscheduled event has not started.
func (l Lifecycle) HasStarted(now time.Time) bool {
	return l.begun(now)
}

// begun says the start has come: the schedule time has passed, and in the button mode the button has been pressed (the
// press moves StartAt to T0, so the countdown is not begun until T0).
func (l Lifecycle) begun(now time.Time) bool {
	if !l.Configured || now.Before(l.StartAt) {
		return false
	}
	return l.StartMode == StartBySchedule || l.StartedAt != nil
}

// Pressed says the button has been pressed (T0 may still be ahead).
func (l Lifecycle) Pressed() bool { return l.StartMode == StartByButton && l.StartedAt != nil }

// DeployAnchor is the moment the machines are built for: ReadyBy when the organizer set one and the button has not been
// pressed, else the start (after the press the start is T0).
func (l Lifecycle) DeployAnchor() time.Time {
	if l.ReadyBy != nil && !l.Pressed() {
		return *l.ReadyBy
	}
	return l.StartAt
}

// RuntimeOpen permits participant activity that changes competition state:
// lab deployment and answer submission. Publication makes an event visible;
// only start makes its runtime available.
func (l Lifecycle) RuntimeOpen(now time.Time) bool {
	return l.Status(now) == LifecycleStarted
}

// JoinClosesAt is the single moment the join period ends: the start when
// joining locks at the start, otherwise the effective finish (or the scheduled
// withdrawal of an event that never finishes on its own). Registration and the
// team roster both follow it. nil means it never closes on its own.
func (l Lifecycle) JoinClosesAt() *time.Time {
	if !l.Configured {
		return nil
	}
	if l.JoinPolicy == JoinPolicyLockedAtStart && (l.StartMode == StartBySchedule || l.StartedAt != nil) {
		return cloneTime(&l.StartAt)
	}
	if finish := l.EffectiveFinishAt(); finish != nil {
		return finish
	}
	return cloneTime(l.WithdrawAt)
}

// JoinPeriodOpen reports whether the join period has not closed yet. It is the
// one shared rule behind RegistrationOpen and RosterOpen; publication is the
// only thing registration adds on top.
func (l Lifecycle) JoinPeriodOpen(now time.Time) bool {
	if !l.Configured {
		return false
	}
	if closes := l.JoinClosesAt(); closes != nil && !now.Before(*closes) {
		return false
	}
	status := l.Status(now)
	return status != LifecycleFinished && status != LifecycleWithdrawn
}

// RegistrationOpen derives the registration window independently of the
// Registration mode (closed/open/approval) configured on EventConfig: the join
// period, once the event is published.
func (l Lifecycle) RegistrationOpen(now time.Time) bool {
	return l.JoinPeriodOpen(now) && l.Status(now) != LifecycleNotPublished
}

// RosterOpen determines whether participants may change teams. The roster
// follows the join period exactly (see JoinClosesAt): a rolling event lets
// teams change while it runs and freezes once it finishes or is withdrawn, an
// event that locks joining at the start freezes its roster at the start. After
// a freeze only moderators may change it. Unlike RegistrationOpen, this does
// not require publication: a manager may assemble approved rosters before
// publishing.
func (l Lifecycle) RosterOpen(now time.Time) bool {
	return l.JoinPeriodOpen(now)
}

func cloneTime(value *time.Time) *time.Time {
	if value == nil {
		return nil
	}
	copy := *value
	return &copy
}

// FormsTeamsAtStart says that every team forms by itself now: the event does not
// accept late joiners, so the start closes the rosters. With late join a team
// forms only when its captain confirms it.
func (l Lifecycle) FormsTeamsAtStart(now time.Time) bool {
	return l.JoinPolicy == JoinPolicyLockedAtStart && !l.StartAt.IsZero() && l.begun(now)
}
