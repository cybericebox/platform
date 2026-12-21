// Package taskAccessModel is the one rule that says what a team may do with a task of an event at a moment: see it,
// read its files, answer, open a hint, reach its machines. Every participant path (board, texts, files, hints, answers,
// status and link of the lab, checks, VPN) asks it; none of them keeps a rule of its own.
//
// The function is pure: the use case loads the facts (event window, publication, stage, prerequisites, what the person
// still has to confirm) and the package decides. Where two old paths disagreed the stricter answer won; the list is in
// the commit that introduced the package.
package taskAccessModel

import (
	eventModel "github.com/cybericebox/backend/internal/model/event"
)

// State is the answer for one task.
type State string

const (
	// StateHidden: the team does not know the task exists (not published, set removed, its part not open yet).
	StateHidden State = "hidden"
	// StateClosed: the task is on the board but cannot be used now; Reason says why.
	StateClosed State = "closed"
	// StateOpen: the team works on it.
	StateOpen State = "open"
	// StatePractice: the part is over but returnable: answers are checked and shown, never rated.
	StatePractice State = "practice"
	// StateOver: the time is gone for good; the text and the team's own work stay readable.
	StateOver State = "over"
)

// Reason is why a task is hidden, closed or over, in the words of the participant.
type Reason string

const (
	ReasonNone         Reason = ""
	ReasonTime         Reason = "time"
	ReasonDependency   Reason = "dependency"
	ReasonConfirmation Reason = "confirmation"
)

// Cause is the exact fact behind the state. Paths map it to the error they always gave.
type Cause string

const (
	CauseNone Cause = ""
	// Hidden.
	CauseNotReady      Cause = "not_ready"     // the team's copy is not published to the board
	CauseNotPublished  Cause = "not_published" // the organiser has not published the task
	CauseDetached      Cause = "detached"      // the set was removed from the event
	CauseStageUpcoming Cause = "stage_upcoming"
	// Closed.
	CauseEventNotStarted Cause = "event_not_started"
	CauseEventWithdrawn  Cause = "event_withdrawn"
	CauseDependency      Cause = "dependency"
	CauseConfirmation    Cause = "confirmation"
	// Over.
	CauseStageClosed   Cause = "stage_closed"
	CauseEventFinished Cause = "event_finished"
)

// Capability is a thing a page or a form may block until it is confirmed.
type Capability string

const (
	CapabilityView   Capability = "challenge.view"
	CapabilitySubmit Capability = "challenge.submit"
	CapabilityLab    Capability = "lab.access"
)

// Gates are the capabilities the person is blocked from by something they have not confirmed yet.
type Gates struct {
	View, Submit, Lab bool
}

// Blocked says whether the capability is blocked.
func (g Gates) Blocked(c Capability) bool {
	switch c {
	case CapabilityView:
		return g.View
	case CapabilitySubmit:
		return g.Submit
	case CapabilityLab:
		return g.Lab
	}
	return false
}

// Facts is everything the rule needs about one task of one team at one moment.
type Facts struct {
	// Event is the lifecycle status of the event at the moment.
	Event eventModel.LifecycleStatus
	// TeamPublished: the team's copy of the task is on its board.
	TeamPublished bool
	// Published: the organiser published the task.
	Published bool
	// Detached: the set of the task was removed from the event.
	Detached bool
	// Stage is the phase of the task's part at the moment (open when it has none).
	Stage eventModel.StagePhase
	// PrerequisitesSolved: the team solved every task this one waits for.
	PrerequisitesSolved bool
	Gates               Gates
}

// Decision is the answer. Its methods say what the team may do; the fields say why not.
type Decision struct {
	State  State
	Reason Reason
	Cause  Cause
	// Locked: the task waits for another one; only its name is shown. It holds in every state that is shown at all.
	Locked bool
	// Event is the lifecycle status the decision was made for.
	Event eventModel.LifecycleStatus
	Gates Gates
}

// Decide applies the rule. The order is the order of the facts a participant would meet: first whether the task exists
// for the team at all, then the clock, then what it waits for, then what the person still has to confirm.
func Decide(f Facts) Decision {
	d := Decision{Event: f.Event, Gates: f.Gates, Locked: !f.PrerequisitesSolved}
	switch {
	case !f.TeamPublished:
		return d.with(StateHidden, ReasonNone, CauseNotReady)
	case !f.Published:
		return d.with(StateHidden, ReasonNone, CauseNotPublished)
	case f.Detached:
		return d.with(StateHidden, ReasonNone, CauseDetached)
	case f.Stage.Hidden():
		return d.with(StateHidden, ReasonTime, CauseStageUpcoming)
	}
	if f.Stage == eventModel.StagePhaseClosed {
		return d.with(StateOver, ReasonTime, CauseStageClosed)
	}
	switch f.Event {
	case eventModel.LifecycleStarted:
	case eventModel.LifecycleFinished:
		return d.with(StateOver, ReasonTime, CauseEventFinished)
	case eventModel.LifecycleWithdrawn:
		return d.with(StateClosed, ReasonTime, CauseEventWithdrawn)
	default:
		return d.with(StateClosed, ReasonTime, CauseEventNotStarted)
	}
	switch {
	case f.Gates.View:
		return d.with(StateClosed, ReasonConfirmation, CauseConfirmation)
	case !f.PrerequisitesSolved:
		return d.with(StateClosed, ReasonDependency, CauseDependency)
	case f.Stage == eventModel.StagePhaseEndedReturnable:
		return d.with(StatePractice, ReasonNone, CauseNone)
	}
	return d.with(StateOpen, ReasonNone, CauseNone)
}

func (d Decision) with(state State, reason Reason, cause Cause) Decision {
	d.State, d.Reason, d.Cause = state, reason, cause
	return d
}

// Listed says the task is on the board of the team.
func (d Decision) Listed() bool { return d.State != StateHidden }

// ReadsText says the full text of the task is shown. A locked task shows its name only; a task of a closed window or a
// gate shows nothing a participant could use.
func (d Decision) ReadsText() bool {
	if d.Gates.View || d.Locked {
		return false
	}
	switch d.State {
	case StateOpen, StatePractice, StateOver:
		return true
	}
	return false
}

// ReadsFiles says the files of the task may be downloaded: whoever reads the text may.
func (d Decision) ReadsFiles() bool { return d.ReadsText() }

// CanSubmit says an answer is checked: open or practice, nothing it waits for, nothing to confirm first.
func (d Decision) CanSubmit() bool {
	return d.working() && !d.Gates.Submit
}

// CanHint says a hint may be opened. After the event a hint is free and only reading is left (the event is over);
// a part that closed for good refuses hints.
func (d Decision) CanHint() bool {
	if d.State == StateOver && d.Cause == CauseEventFinished {
		return !d.Locked && !d.Gates.View && !d.Gates.Submit
	}
	return d.working() && !d.Gates.Submit
}

// CanUseMachine says the machines of the task are reachable: the task works, the event runs, nothing to confirm first.
func (d Decision) CanUseMachine() bool {
	return d.working() && !d.Gates.Lab
}

// Rated says a solve counts for the rating.
func (d Decision) Rated() bool { return d.State == StateOpen }

func (d Decision) working() bool {
	return (d.State == StateOpen || d.State == StatePractice) && !d.Locked && !d.Gates.View
}

// Window is the part of the rule that does not depend on a task: what the event clock allows.

// ReadsBoard says the board of the event may be shown: it runs or has finished.
func ReadsBoard(status eventModel.LifecycleStatus) bool {
	return status == eventModel.LifecycleStarted || status == eventModel.LifecycleFinished
}

// VPNWindow says a person's VPN profile may be handed out and tried: from the publication (the trial before the day)
// until the event finishes.
func VPNWindow(status eventModel.LifecycleStatus) bool {
	return status == eventModel.LifecyclePublished || status == eventModel.LifecycleStarted
}

// MachinesWindow says the machines of the event may be reached: only while it runs.
func MachinesWindow(status eventModel.LifecycleStatus) bool {
	return status == eventModel.LifecycleStarted
}
