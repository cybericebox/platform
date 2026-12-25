package taskAccessModel

import (
	"testing"

	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
)

func running() Facts {
	return Facts{Event: eventModel.LifecycleStarted, Started: true, TeamPublished: true, Published: true, Stage: eventModel.StagePhaseOpen, PrerequisitesSolved: true}
}

func TestDecide(t *testing.T) {
	tests := []struct {
		name                        string
		mutate                      func(*Facts)
		state                       State
		reason                      Reason
		cause                       Cause
		text, submit, hint, machine bool
	}{
		{"open", func(*Facts) {}, StateOpen, ReasonNone, CauseNone, true, true, true, true},
		{"team copy not published", func(f *Facts) { f.TeamPublished = false }, StateHidden, ReasonNone, CauseNotReady, false, false, false, false},
		{"not published", func(f *Facts) { f.Published = false }, StateHidden, ReasonNone, CauseNotPublished, false, false, false, false},
		{"set removed", func(f *Facts) { f.Detached = true }, StateHidden, ReasonNone, CauseDetached, false, false, false, false},
		{"part not open yet", func(f *Facts) { f.Stage = eventModel.StagePhaseUpcoming }, StateHidden, ReasonTime, CauseStageUpcoming, false, false, false, false},
		{"event not started", func(f *Facts) { f.Event = eventModel.LifecyclePublished }, StateClosed, ReasonTime, CauseEventNotStarted, false, false, false, false},
		{"event not published", func(f *Facts) { f.Event = eventModel.LifecycleNotPublished }, StateClosed, ReasonTime, CauseEventNotStarted, false, false, false, false},
		{"event withdrawn", func(f *Facts) { f.Event = eventModel.LifecycleWithdrawn }, StateClosed, ReasonTime, CauseEventWithdrawn, false, false, false, false},
		{"event finished: read and free hints only", func(f *Facts) { f.Event = eventModel.LifecycleFinished }, StateOver, ReasonTime, CauseEventFinished, true, false, true, false},
		{"part closed for good", func(f *Facts) { f.Stage = eventModel.StagePhaseClosed }, StateOver, ReasonTime, CauseStageClosed, true, false, false, false},
		{"part closed and event finished: no hints", func(f *Facts) {
			f.Stage, f.Event = eventModel.StagePhaseClosed, eventModel.LifecycleFinished
		}, StateOver, ReasonTime, CauseStageClosed, true, false, false, false},
		{"waits for another task", func(f *Facts) { f.PrerequisitesSolved = false }, StateClosed, ReasonDependency, CauseDependency, false, false, false, false},
		{"waits and part closed: over, still locked text", func(f *Facts) {
			f.PrerequisitesSolved, f.Stage = false, eventModel.StagePhaseClosed
		}, StateOver, ReasonTime, CauseStageClosed, false, false, false, false},
		{"question withdrawn: the text stays, nothing is accepted", func(f *Facts) { f.Withdrawn = true }, StateOver, ReasonWithdrawn, CauseQuestionWithdrawn, true, false, false, false},
		{"view gate", func(f *Facts) { f.Gates.View = true }, StateClosed, ReasonConfirmation, CauseConfirmation, false, false, false, false},
		{"submit gate keeps reading", func(f *Facts) { f.Gates.Submit = true }, StateOpen, ReasonNone, CauseNone, true, false, false, true},
		{"lab gate keeps the rest", func(f *Facts) { f.Gates.Lab = true }, StateOpen, ReasonNone, CauseNone, true, true, true, false},
		{"big task not open yet at a time", func(f *Facts) { f.Placement = Placement{NotOpen: true} }, StateClosed, ReasonTime, CauseNotOpen, false, false, false, false},
		{"big task waits for the button", func(f *Facts) { f.Placement = Placement{NotOpen: true, ByButton: true} }, StateClosed, ReasonButton, CauseNotOpen, false, false, false, false},
		{"big task comes after another", func(f *Facts) { f.Placement = Placement{WaitsForAfter: true} }, StateClosed, ReasonDependency, CauseAfter, false, false, false, false},
		{"big task closed on its time: readable, nothing accepted", func(f *Facts) { f.Placement = Placement{Closed: true} }, StateOver, ReasonTime, CauseTaskClosed, true, false, false, false},
		{"never opened and its time is over: hidden", func(f *Facts) { f.Placement = Placement{NotOpen: true, ByButton: true, Closed: true} }, StateHidden, ReasonNone, CauseNeverOpened, false, false, false, false},
		{"never opened and the event is over: hidden", func(f *Facts) {
			f.Placement, f.Event = Placement{NotOpen: true, ByButton: true}, eventModel.LifecycleFinished
		}, StateHidden, ReasonNone, CauseNeverOpened, false, false, false, false},
		{"never opened and the part is closed: hidden", func(f *Facts) {
			f.Placement, f.Stage = Placement{NotOpen: true}, eventModel.StagePhaseClosed
		}, StateHidden, ReasonNone, CauseNeverOpened, false, false, false, false},
		{"waits for another big task after the event: still readable", func(f *Facts) {
			f.Placement, f.Event = Placement{WaitsForAfter: true}, eventModel.LifecycleFinished
		}, StateOver, ReasonTime, CauseEventFinished, true, false, true, false},
		{"closed big task in a finished event: no free hints either", func(f *Facts) {
			f.Placement, f.Event = Placement{Closed: true}, eventModel.LifecycleFinished
		}, StateOver, ReasonTime, CauseTaskClosed, true, false, false, false},
		{"view gate after the event", func(f *Facts) {
			f.Event, f.Gates.View = eventModel.LifecycleFinished, true
		}, StateOver, ReasonTime, CauseEventFinished, false, false, false, false},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			f := running()
			tc.mutate(&f)
			d := Decide(f)
			if d.State != tc.state || d.Reason != tc.reason || d.Cause != tc.cause {
				t.Fatalf("got %s/%s/%s, want %s/%s/%s", d.State, d.Reason, d.Cause, tc.state, tc.reason, tc.cause)
			}
			if got := d.ReadsText(); got != tc.text {
				t.Errorf("ReadsText = %v, want %v", got, tc.text)
			}
			if got := d.ReadsFiles(); got != tc.text {
				t.Errorf("ReadsFiles = %v, want %v", got, tc.text)
			}
			if got := d.CanSubmit(); got != tc.submit {
				t.Errorf("CanSubmit = %v, want %v", got, tc.submit)
			}
			if got := d.CanHint(); got != tc.hint {
				t.Errorf("CanHint = %v, want %v", got, tc.hint)
			}
			if got := d.CanUseMachine(); got != tc.machine {
				t.Errorf("CanUseMachine = %v, want %v", got, tc.machine)
			}
		})
	}
}

func TestDecideListedAndRated(t *testing.T) {
	f := running()
	if d := Decide(f); !d.Listed() || !d.Rated() {
		t.Fatalf("an open task is listed and rated: %+v", d)
	}
	f.Published = false
	if d := Decide(f); d.Listed() {
		t.Fatalf("an unpublished task is not listed: %+v", d)
	}
}

func TestLockedHoldsWhereTheTaskIsShown(t *testing.T) {
	f := running()
	f.PrerequisitesSolved = false
	f.Event = eventModel.LifecycleFinished
	if d := Decide(f); !d.Locked || d.ReadsText() {
		t.Fatalf("a locked task shows its name only, also after the event: %+v", d)
	}
}

func TestWindows(t *testing.T) {
	for _, tc := range []struct {
		status          eventModel.LifecycleStatus
		board, vpn, lab bool
	}{
		{eventModel.LifecycleNotPublished, false, false, false},
		{eventModel.LifecyclePublished, false, true, false},
		{eventModel.LifecycleStarted, true, true, true},
		{eventModel.LifecycleFinished, true, false, false},
		{eventModel.LifecycleWithdrawn, false, false, false},
	} {
		if ReadsBoard(tc.status, true) != tc.board || VPNWindow(tc.status) != tc.vpn || MachinesWindow(tc.status) != tc.lab {
			t.Errorf("status %d: board %v vpn %v machines %v", tc.status, ReadsBoard(tc.status, true), VPNWindow(tc.status), MachinesWindow(tc.status))
		}
	}
}

func TestGatesBlocked(t *testing.T) {
	g := Gates{View: true}
	if !g.Blocked(CapabilityView) || g.Blocked(CapabilitySubmit) || g.Blocked(CapabilityLab) || g.Blocked("other") {
		t.Fatalf("%+v", g)
	}
}

func TestQuestionsListed(t *testing.T) {
	for name, tc := range map[string]struct {
		mutate func(*Facts)
		listed bool
	}{
		"open":                 {func(*Facts) {}, true},
		"locked by a question": {func(f *Facts) { f.PrerequisitesSolved = false }, true},
		"not open":             {func(f *Facts) { f.Placement.NotOpen = true }, false},
		"after another":        {func(f *Facts) { f.Placement.WaitsForAfter = true }, false},
		"to confirm":           {func(f *Facts) { f.Gates.View = true }, false},
		"closed on its time":   {func(f *Facts) { f.Placement.Closed = true }, true},
		"hidden":               {func(f *Facts) { f.Published = false }, false},
	} {
		f := running()
		tc.mutate(&f)
		if got := Decide(f).QuestionsListed(); got != tc.listed {
			t.Errorf("%s: QuestionsListed = %v, want %v", name, got, tc.listed)
		}
	}
}

func TestDecideBigTask(t *testing.T) {
	for name, tc := range map[string]struct {
		mutate func(*Facts)
		listed bool
		state  BigTaskState
		reason Reason
	}{
		"open":                           {func(*Facts) {}, true, BigTaskOpen, ReasonNone},
		"question locks do not close it": {func(f *Facts) { f.PrerequisitesSolved = false }, true, BigTaskOpen, ReasonNone},
		"at a time":                      {func(f *Facts) { f.Placement.NotOpen = true }, true, BigTaskClosed, ReasonTime},
		"by the button":                  {func(f *Facts) { f.Placement = Placement{NotOpen: true, ByButton: true} }, true, BigTaskClosed, ReasonButton},
		"after another":                  {func(f *Facts) { f.Placement.WaitsForAfter = true }, true, BigTaskClosed, ReasonDependency},
		"closed on its time":             {func(f *Facts) { f.Placement.Closed = true }, true, BigTaskOver, ReasonTime},
		"event finished":                 {func(f *Facts) { f.Event = eventModel.LifecycleFinished }, true, BigTaskOver, ReasonTime},
		"not published":                  {func(f *Facts) { f.Published = false }, false, "", ReasonNone},
	} {
		f := running()
		tc.mutate(&f)
		got := DecideBigTask(f)
		if got.Listed != tc.listed || got.State != tc.state || got.Reason != tc.reason {
			t.Errorf("%s: %+v, want listed=%v %s/%s", name, got, tc.listed, tc.state, tc.reason)
		}
	}
}

func TestWithdrawnQuestionChangesOnlyWhatWouldBeWorkingOrOver(t *testing.T) {
	scenarios := []struct {
		name      string
		mutate    func(*Facts)
		unchanged bool // hidden or closed: the withdrawal changes nothing, so no text comes before its time
	}{
		{"event not started", func(f *Facts) { f.Event = eventModel.LifecyclePublished }, true},
		{"event withdrawn", func(f *Facts) { f.Event = eventModel.LifecycleWithdrawn }, true},
		{"big task not open by time", func(f *Facts) { f.Placement = Placement{NotOpen: true} }, true},
		{"big task not open by the button", func(f *Facts) { f.Placement = Placement{NotOpen: true, ByButton: true} }, true},
		{"big task waits for another", func(f *Facts) { f.Placement = Placement{WaitsForAfter: true} }, true},
		{"confirmation of a form to read", func(f *Facts) { f.Gates.View = true }, true},
		{"part not open yet", func(f *Facts) { f.Stage = eventModel.StagePhaseUpcoming }, true},
		{"not published", func(f *Facts) { f.Published = false }, true},
		{"locked by a question before it", func(f *Facts) { f.PrerequisitesSolved = false }, true},
		{"open", func(*Facts) {}, false},
		{"part closed", func(f *Facts) { f.Stage = eventModel.StagePhaseClosed }, false},
		{"big task closed on its time", func(f *Facts) { f.Placement = Placement{Closed: true} }, false},
		{"event finished", func(f *Facts) { f.Event = eventModel.LifecycleFinished }, false},
		{"locked and the part closed", func(f *Facts) { f.PrerequisitesSolved, f.Stage = false, eventModel.StagePhaseClosed }, false},
	}
	for _, sc := range scenarios {
		t.Run(sc.name, func(t *testing.T) {
			f := running()
			sc.mutate(&f)
			base := Decide(f)
			f.Withdrawn = true
			got := Decide(f)
			if sc.unchanged {
				if got != base {
					t.Fatalf("withdrawn = %+v, want it unchanged %+v", got, base)
				}
				return
			}
			if got.State != StateOver || got.Cause != CauseQuestionWithdrawn || got.Reason != ReasonWithdrawn {
				t.Fatalf("withdrawn = %+v, want over by the withdrawal", got)
			}
			if got.CanSubmit() || got.CanHint() || got.CanUseMachine() {
				t.Fatalf("a withdrawn question takes no answer, hint or machine: %+v", got)
			}
			if got.ReadsText() != base.ReadsText() || got.QuestionsListed() != base.QuestionsListed() || got.Locked != base.Locked || got.Gates != base.Gates {
				t.Fatalf("the text is read as before (%v), listed as before (%v), locked and gates stay: %+v vs %+v", base.ReadsText(), base.QuestionsListed(), got, base)
			}
		})
	}
}

func TestBigTaskQuestionsListedFollowsTheDecision(t *testing.T) {
	for _, tc := range []struct {
		name   string
		mutate func(*Facts)
		want   bool
	}{
		{"open", func(*Facts) {}, true},
		{"part not begun", func(f *Facts) { f.Stage = eventModel.StagePhaseUpcoming }, false},
		{"not open by the button", func(f *Facts) { f.Placement = Placement{NotOpen: true, ByButton: true} }, false},
		{"not open by its time", func(f *Facts) { f.Placement = Placement{NotOpen: true} }, false},
		{"spare task never opened, event over", func(f *Facts) { f.Placement = Placement{NotOpen: true}; f.Event = eventModel.LifecycleFinished }, false},
		{"closed on its own time", func(f *Facts) { f.Placement = Placement{Closed: true} }, true},
		{"part closed", func(f *Facts) { f.Stage = eventModel.StagePhaseClosed }, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f := running()
			tc.mutate(&f)
			if got := DecideBigTask(f).QuestionsListed(); got != tc.want {
				t.Fatalf("QuestionsListed = %v, want %v", got, tc.want)
			}
		})
	}
}

// The jury's standing of a team: it reads, it does not answer or ask for hints; an excluded team is not rated.
func TestStandingOfTheTeam(t *testing.T) {
	open := Facts{Event: eventModel.LifecycleStarted, TeamPublished: true, Published: true, PrerequisitesSolved: true, Stage: eventModel.StagePhaseOpen}
	base := Decide(open)
	if !base.CanSubmit() || !base.CanHint() || !base.Rated() {
		t.Fatalf("a team without a standing works: %+v", base)
	}
	for _, standing := range []Standing{StandingSuspended, StandingExcluded} {
		f := open
		f.Standing = standing
		d := Decide(f)
		if d.State != StateOpen || !d.ReadsText() || !d.CanUseMachine() {
			t.Fatalf("%s: it still reads and keeps its machines: %+v", standing, d)
		}
		if d.CanSubmit() || d.CanHint() {
			t.Fatalf("%s: it must not answer or open hints", standing)
		}
		if d.Rated() != (standing != StandingExcluded) {
			t.Fatalf("%s: rated = %v", standing, d.Rated())
		}
	}
}
