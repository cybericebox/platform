// Package taskAccessModel is the one rule that says what a team may do with a task of an event at a moment: see it,
// read its files, answer, open a hint, reach its machines. Every participant path (board, texts, files, hints, answers,
// status and link of the lab, checks, VPN) asks it; none of them keeps a rule of its own.
//
// The function is pure: the use case loads the facts (event window, publication, stage, prerequisites, what the person
// still has to confirm) and the package decides. Where two old paths disagreed the stricter answer won; the list is in
// the commit that introduced the package.
package taskAccessModel

import (
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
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
	// StateOver: the time is gone for good; the text and the team's own work stay readable.
	StateOver State = "over"
)

// Reason is why a task is hidden, closed or over, in the words of the participant.
type Reason string

const (
	ReasonNone Reason = ""
	ReasonTime Reason = "time"
	// ReasonButton: the big task opens when the organizer presses the button.
	ReasonButton       Reason = "button"
	ReasonDependency   Reason = "dependency"
	ReasonConfirmation Reason = "confirmation"
	// ReasonWithdrawn: the organizers withdrew the question; its text stays readable.
	ReasonWithdrawn Reason = "withdrawn"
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
	// CauseNotOpen: the big task is not open yet (at a time or by the button; Reason tells which).
	CauseNotOpen Cause = "not_open"
	// CauseNeverOpened: the big task never opened and its time or the event is over; it is not shown at all.
	CauseNeverOpened Cause = "never_opened"
	// CauseAfter: the big task comes after other big tasks the team has not finished.
	CauseAfter Cause = "after"
	// Over.
	CauseStageClosed Cause = "stage_closed"
	// CauseTaskClosed: the big task has its own closing time and it has passed.
	CauseTaskClosed    Cause = "task_closed"
	CauseEventFinished Cause = "event_finished"
	// CauseQuestionWithdrawn: the question was withdrawn; the text and the team's own work stay readable, nothing is accepted.
	CauseQuestionWithdrawn Cause = "question_withdrawn"
)

// Standing is what the jury decided about the team: nothing (the empty value), suspended or excluded.
type Standing string

const (
	// StandingSuspended: the team cannot answer or open hints; its machines stay.
	StandingSuspended Standing = "suspended"
	// StandingExcluded: the team's answers are not taken and are not rated; it still reads the tasks.
	StandingExcluded Standing = "excluded"
)

// Gates are what the person is held from by something they have not done yet. View: a page or a form to confirm, or
// required fields to fill, close the tasks with everything in them.
type Gates struct {
	View bool
}

// Placement is what the place of the big task in the event says about one moment. Its zero value says nothing
// (the task is open with its part), so a task without a place behaves as before.
type Placement struct {
	// Unscheduled: nobody chose when the module shows, so the team does not know it exists.
	Unscheduled bool
	// NotOpen: the big task has not opened yet; ByButton says it waits for the organizer's button, otherwise for its time.
	NotOpen  bool
	ByButton bool
	// WaitsForAfter: the team has not finished every big task this one comes after.
	WaitsForAfter bool
	// Closed: the closing time of the big task has passed.
	Closed bool
	// HiddenBeforeOpen: it appears only at its opening. HiddenAfterClose: after its end (or its part's) it disappears.
	HiddenBeforeOpen, HiddenAfterClose bool
}

// HiddenBySetting says that the organiser's setting takes the module from the board now: the participants are told
// nothing of it, not its name, not its count.
func (p Placement) HiddenBySetting(stage eventModel.StagePhase) bool {
	return p.NotOpen && p.HiddenBeforeOpen || (p.Closed || stage == eventModel.StagePhaseClosed) && p.HiddenAfterClose
}

// Facts is everything the rule needs about one task of one team at one moment.
type Facts struct {
	// Event is the lifecycle status of the event at the moment.
	Event eventModel.LifecycleStatus
	// Started: the start of the event has really come (Lifecycle.HasStarted). An event whose planned end passed without
	// a start is finished, and nothing of it was ever open. A running event has started by definition.
	Started bool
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
	// Withdrawn: the organizers withdrew the question (a standing correction).
	Withdrawn bool
	Placement Placement
	Gates     Gates
	// Standing is what the jury decided about the team.
	Standing Standing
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
	// Standing: the team is suspended or excluded; it reads, it does not answer or ask for hints.
	Standing Standing
}

// Decide applies the rule. The order is the order of the facts a participant would meet: first whether the task exists
// for the team at all, then the clock, then what it waits for, then what the person still has to confirm.
func Decide(f Facts) Decision {
	d := decide(f)
	if f.Withdrawn {
		// A withdrawn question takes no answers and no hints, and its text is read only when it would be read anyway: the
		// ordinary decision comes first, and the withdrawal turns an open or an over task into one that is over for it. What
		// is hidden or closed stays so (a text is never shown before its time), and Locked and the gates stay as they were.
		switch d.State {
		case StateOpen, StateOver:
			return d.with(StateOver, ReasonWithdrawn, CauseQuestionWithdrawn)
		}
	}
	return d
}

// decide is the rule without the withdrawal of the question.
func decide(f Facts) Decision {
	d := Decision{Event: f.Event, Gates: f.Gates, Locked: !f.PrerequisitesSolved, Standing: f.Standing}
	switch {
	case !f.TeamPublished:
		return d.with(StateHidden, ReasonNone, CauseNotReady)
	case !f.Published:
		return d.with(StateHidden, ReasonNone, CauseNotPublished)
	case f.Detached:
		return d.with(StateHidden, ReasonNone, CauseDetached)
	case f.Placement.Unscheduled:
		return d.with(StateHidden, ReasonNone, CauseNotPublished)
	case f.Stage.Hidden():
		return d.with(StateHidden, ReasonTime, CauseStageUpcoming)
	case f.Placement.HiddenBySetting(f.Stage):
		return d.with(StateHidden, ReasonNone, CauseNotPublished)
	}
	// A big task that never opened (a spare one the organizer kept shut) is never shown once its time or the event is over: there
	// is nothing the team ever had to read.
	if f.Placement.NotOpen && (f.Stage == eventModel.StagePhaseClosed || f.Placement.Closed || f.Event == eventModel.LifecycleFinished) {
		return d.with(StateHidden, ReasonNone, CauseNeverOpened)
	}
	// A withdrawn event shows nothing, and before the start nothing is read, whatever a part or a closing time of its
	// own says.
	if f.Event == eventModel.LifecycleWithdrawn {
		return d.with(StateClosed, ReasonTime, CauseEventWithdrawn)
	}
	if !hasBegun(f.Event, f.Started) {
		return d.with(StateClosed, ReasonTime, CauseEventNotStarted)
	}
	if f.Stage == eventModel.StagePhaseClosed {
		return d.with(StateOver, ReasonTime, CauseStageClosed)
	}
	// A big task that closed on its own time: the text stays readable, nothing else is accepted.
	if f.Placement.Closed {
		return d.with(StateOver, ReasonTime, CauseTaskClosed)
	}
	switch f.Event {
	case eventModel.LifecycleStarted:
	case eventModel.LifecycleFinished:
		return d.with(StateOver, ReasonTime, CauseEventFinished)
	default:
		return d.with(StateClosed, ReasonTime, CauseEventNotStarted)
	}
	switch {
	case f.Gates.View:
		return d.with(StateClosed, ReasonConfirmation, CauseConfirmation)
	case f.Placement.NotOpen && f.Placement.ByButton:
		return d.with(StateClosed, ReasonButton, CauseNotOpen)
	case f.Placement.NotOpen:
		return d.with(StateClosed, ReasonTime, CauseNotOpen)
	case f.Placement.WaitsForAfter:
		return d.with(StateClosed, ReasonDependency, CauseAfter)
	case !f.PrerequisitesSolved:
		return d.with(StateClosed, ReasonDependency, CauseDependency)
	}
	return d.with(StateOpen, ReasonNone, CauseNone)
}

func (d Decision) with(state State, reason Reason, cause Cause) Decision {
	d.State, d.Reason, d.Cause = state, reason, cause
	return d
}

// Listed says the task is on the board of the team.
func (d Decision) Listed() bool { return d.State != StateHidden }

// QuestionsListed says the questions of the task may be listed at all. A big task that is not open, waits for another
// one or waits for a confirmation tells only what opens it: no question, no name of a question, no count.
func (d Decision) QuestionsListed() bool {
	if !d.Listed() {
		return false
	}
	if d.State == StateClosed {
		switch d.Cause {
		case CauseNotOpen, CauseAfter, CauseConfirmation:
			return false
		}
	}
	return true
}

// BigTaskState is the state of a whole big task for the board, in the words of the participant.
type BigTaskState string

const (
	BigTaskOpen   BigTaskState = "open"
	BigTaskClosed BigTaskState = "closed"
	BigTaskOver   BigTaskState = "over"
)

// BigTask is the decision for a whole big task: the same rule as for a question, asked without the question's own
// prerequisites. Listed is false for a task the team does not know exists.
type BigTask struct {
	Listed bool
	State  BigTaskState
	Reason Reason
	Cause  Cause
	// questions: the questions of the task may be listed (see Decision.QuestionsListed).
	questions bool
}

// QuestionsListed says the questions of the big task may be listed or counted for the team; a screen that tells
// everybody the same has the same rule.
func (b BigTask) QuestionsListed() bool { return b.questions }

// DecideBigTask answers for a big task. The facts hold what is known of the task as a whole (its publication, its part,
// its place); the question prerequisites are not part of it.
func DecideBigTask(f Facts) BigTask {
	f.PrerequisitesSolved = true
	d := Decide(f)
	out := BigTask{Listed: d.Listed(), Reason: d.Reason, Cause: d.Cause, questions: d.QuestionsListed()}
	switch d.State {
	case StateOpen:
		out.State = BigTaskOpen
	case StateClosed:
		out.State = BigTaskClosed
	case StateOver:
		out.State = BigTaskOver
	}
	return out
}

// ReadsText says the full text of the task is shown. A locked task shows its name only; a task of a closed window or a
// gate shows nothing a participant could use.
func (d Decision) ReadsText() bool {
	if d.Gates.View || d.Locked {
		return false
	}
	switch d.State {
	case StateOpen, StateOver:
		return true
	}
	return false
}

// ReadsFiles says the files of the task may be downloaded: whoever reads the text may.
func (d Decision) ReadsFiles() bool { return d.ReadsText() }

// CanSubmit says an answer is checked: the task is open, nothing it waits for, nothing to confirm first.
func (d Decision) CanSubmit() bool {
	return d.working() && d.Standing == ""
}

// CanHint says a hint may be opened. After the event a hint is free and only reading is left (the event is over);
// a part that closed for good refuses hints.
func (d Decision) CanHint() bool {
	if d.State == StateOver && d.Cause == CauseEventFinished {
		return !d.Locked && !d.Gates.View
	}
	return d.working() && d.Standing == ""
}

// CanUseMachine says the machines of the task are reachable: the task works, the event runs, nothing to confirm first.
func (d Decision) CanUseMachine() bool {
	return d.working()
}

// Rated says a solve counts for the rating.
func (d Decision) Rated() bool { return d.State == StateOpen && d.Standing != StandingExcluded }

func (d Decision) working() bool {
	return d.State == StateOpen && !d.Locked && !d.Gates.View
}

// Window is the part of the rule that does not depend on a task: what the event clock allows.

// ReadsBoard says the board of the event may be shown: it runs, or it has finished after it really started.
func ReadsBoard(status eventModel.LifecycleStatus, started bool) bool {
	return hasBegun(status, started) && (status == eventModel.LifecycleStarted || status == eventModel.LifecycleFinished)
}

func hasBegun(status eventModel.LifecycleStatus, started bool) bool {
	return started || status == eventModel.LifecycleStarted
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
