package taskAccessModel

import (
	"testing"
	"time"

	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
)

// Before the start nothing of a task is open: every lifecycle state, both start modes, every thing a participant path
// asks. The paths of the use case all go through Decide, DecideBigTask or ReadsBoard.
func TestNothingOpensBeforeTheStart(t *testing.T) {
	now := time.Date(2026, 12, 24, 12, 0, 0, 0, time.UTC)
	at := func(d time.Duration) *time.Time { v := now.Add(d); return &v }
	lifecycle := func(mode eventModel.StartMode, start time.Duration, finish time.Duration, pressed bool) eventModel.Lifecycle {
		l := eventModel.Lifecycle{Configured: true, PublishAt: now.Add(-48 * time.Hour), StartAt: now.Add(start), FinishAt: at(finish), StartMode: mode}
		if pressed {
			l.StartedAt = at(start)
		}
		return l
	}
	schedule, button := eventModel.StartBySchedule, eventModel.StartByButton
	finishedByHand := lifecycle(schedule, -2*time.Hour, time.Hour, false)
	finishedByHand.ManualFinishAt = at(-time.Hour)
	withdrawn := lifecycle(schedule, -3*time.Hour, -2*time.Hour, false)
	withdrawn.WithdrawAt = at(-time.Hour)
	notPublished := lifecycle(schedule, 72*time.Hour, 96*time.Hour, false)
	notPublished.PublishAt = now.Add(time.Hour)

	type open struct{ board, text, submit, hint, machine, story bool }
	nothing := open{}
	running := open{true, true, true, true, true, true}
	over := open{board: true, text: true, hint: true, story: true}
	for name, tc := range map[string]struct {
		l    eventModel.Lifecycle
		want open
	}{
		"not published":                              {notPublished, nothing},
		"schedule, before the start":                 {lifecycle(schedule, time.Hour, 2*time.Hour, false), nothing},
		"schedule, running":                          {lifecycle(schedule, -time.Hour, time.Hour, false), running},
		"schedule, finished":                         {lifecycle(schedule, -2*time.Hour, -time.Hour, false), over},
		"schedule, finished by hand":                 {finishedByHand, over},
		"button not pressed, before the plan":        {lifecycle(button, time.Hour, 2*time.Hour, false), nothing},
		"button not pressed, the plan has passed":    {lifecycle(button, -time.Hour, time.Hour, false), nothing},
		"button not pressed, the planned end passed": {lifecycle(button, -2*time.Hour, -time.Hour, false), nothing},
		"button pressed, counting down":              {lifecycle(button, time.Minute, time.Hour, true), nothing},
		"button pressed, running":                    {lifecycle(button, -time.Hour, time.Hour, true), running},
		"button pressed, finished":                   {lifecycle(button, -2*time.Hour, -time.Hour, true), over},
		"withdrawn":                                  {withdrawn, nothing},
	} {
		status, started := tc.l.Status(now), tc.l.HasStarted(now)
		// A part and a closing time of their own must not open anything earlier than the event does.
		for _, stage := range []eventModel.StagePhase{eventModel.StagePhaseOpen, eventModel.StagePhaseClosed} {
			for _, closed := range []bool{false, true} {
				f := Facts{Event: status, Started: started, TeamPublished: true, Published: true, Stage: stage,
					PrerequisitesSolved: true, Placement: Placement{Closed: closed}}
				d, big := Decide(f), DecideBigTask(f)
				got := open{ReadsBoard(status, started), d.ReadsText() && d.ReadsFiles(), d.CanSubmit(), d.CanHint(), d.CanUseMachine(),
					big.Listed && big.State != BigTaskClosed}
				want := tc.want
				if want != nothing && (closed || stage == eventModel.StagePhaseClosed) {
					want = open{board: true, text: true, story: true}
				}
				if got != want {
					t.Errorf("%s (part %d, closed %v): %+v, want %+v", name, stage, closed, got, want)
				}
			}
		}
	}
}
