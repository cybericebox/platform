package eventModel_test

import (
	"testing"
	"time"

	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
)

func runWindow() eventModel.RunWindow {
	end := at(10)
	return eventModel.RunWindow{StartMode: eventModel.StartByButton, StartAt: at(2), EndAt: &end, CountdownSeconds: 10}
}

func TestPlanPressKeepsTheDurationByDefault(t *testing.T) {
	now := at(1)
	res, err := runWindow().PlanPress(now, eventModel.PressOptions{})
	if err != nil {
		t.Fatal(err)
	}
	if !res.T0.Equal(now.Add(10*time.Second)) || !res.Window.StartAt.Equal(res.T0) || res.Window.StartedAt == nil || !res.Window.StartedAt.Equal(res.T0) {
		t.Fatalf("T0: %+v", res)
	}
	if got := res.Window.EndAt.Sub(res.Window.StartAt); got != 8*time.Hour {
		t.Fatalf("the duration is kept: %v", got)
	}
	if !res.Window.PlannedStartAt.Equal(at(2)) || !res.Window.PlannedEndAt.Equal(at(10)) || res.Shift != res.T0.Sub(at(2)) {
		t.Fatalf("the plan is kept: %+v", res)
	}
}

func TestPlanPressKeepEndKeepsTheEndTime(t *testing.T) {
	res, err := runWindow().PlanPress(at(3), eventModel.PressOptions{KeepEnd: true})
	if err != nil || !res.Window.EndAt.Equal(at(10)) {
		t.Fatalf("%+v err=%v", res, err)
	}
	// a press so late that nothing is left of the window
	if _, err = runWindow().PlanPress(at(10), eventModel.PressOptions{KeepEnd: true}); !is(err, eventModel.ErrEventRunEndBeforeStart.Err()) {
		t.Fatalf("an end not after T0: %v", err)
	}
}

func TestPlanPressRefusals(t *testing.T) {
	bySchedule := runWindow()
	bySchedule.StartMode = eventModel.StartBySchedule
	if _, err := bySchedule.PlanPress(at(1), eventModel.PressOptions{}); !is(err, eventModel.ErrEventRunNotPressable.Err()) {
		t.Fatalf("a start by the schedule has no button: %v", err)
	}
	res, _ := runWindow().PlanPress(at(1), eventModel.PressOptions{})
	if _, err := res.Window.PlanPress(at(1), eventModel.PressOptions{}); !is(err, eventModel.ErrEventRunNotPressable.Err()) {
		t.Fatalf("pressed twice: %v", err)
	}
}

func TestPlanCancelNeedsMoreThanASecond(t *testing.T) {
	res, _ := runWindow().PlanPress(at(1), eventModel.PressOptions{})
	t0 := res.T0
	back, err := res.Window.PlanCancel(t0.Add(-2 * time.Second))
	if err != nil || back.StartedAt != nil || !back.StartAt.Equal(at(2)) || !back.EndAt.Equal(at(10)) || back.PlannedStartAt != nil {
		t.Fatalf("cancel: %+v err=%v", back, err)
	}
	for _, left := range []time.Duration{eventModel.CancelWindow, 0, -time.Minute} {
		if _, err = res.Window.PlanCancel(t0.Add(-left)); !is(err, eventModel.ErrEventRunCancelTooLate.Err()) {
			t.Fatalf("left=%v: %v", left, err)
		}
	}
	if _, err = runWindow().PlanCancel(at(1)); !is(err, eventModel.ErrEventRunNotPressed.Err()) {
		t.Fatalf("nothing pressed: %v", err)
	}
}

func TestPlanExtend(t *testing.T) {
	w := runWindow()
	got, err := w.PlanExtend(at(3), 45)
	if err != nil || got.EndAt.Sub(*w.EndAt) != 45*time.Minute {
		t.Fatalf("%+v err=%v", got, err)
	}
	for _, minutes := range []int{0, -1, eventModel.MaxExtendMinutes + 1} {
		if _, err = w.PlanExtend(at(3), minutes); !is(err, eventModel.ErrEventRunExtendInvalid.Err()) {
			t.Fatalf("%d: %v", minutes, err)
		}
	}
	if _, err = w.PlanExtend(at(10), 5); !is(err, eventModel.ErrEventRunEnded.Err()) {
		t.Fatalf("an ended window is not reopened: %v", err)
	}
	open := w
	open.EndAt = nil
	if _, err = open.PlanExtend(at(3), 5); !is(err, eventModel.ErrEventRunEnded.Err()) {
		t.Fatalf("no end to move: %v", err)
	}
}

func buttonLifecycle(t *testing.T) eventModel.Lifecycle {
	t.Helper()
	finish, withdraw := at(10), at(30)
	l, err := eventModel.NewLifecycle(eventModel.JoinPolicyLockedAtStart, at(0), at(2), &finish, &withdraw, nil)
	if err != nil {
		t.Fatal(err)
	}
	l.StartMode, l.CountdownSeconds = eventModel.StartByButton, 10
	return l
}

func TestUnpressedButtonEventNeverStarts(t *testing.T) {
	l := buttonLifecycle(t)
	if l.Status(at(3)) == eventModel.LifecycleStarted {
		t.Fatal("an unpressed button event must not start although the plan has passed")
	}
	res, err := l.RunWindow().PlanPress(at(3), eventModel.PressOptions{})
	if err != nil {
		t.Fatal(err)
	}
	pressed, err := l.WithRunWindow(res.Window)
	if err != nil {
		t.Fatal(err)
	}
	if pressed.Status(res.T0.Add(-time.Second)) == eventModel.LifecycleStarted || pressed.Status(res.T0) != eventModel.LifecycleStarted {
		t.Fatalf("the event starts at T0, not before: %v / %v", pressed.Status(res.T0.Add(-time.Second)), pressed.Status(res.T0))
	}
}

func TestWithRunWindowMovesTheWithdrawalWithALaterEnd(t *testing.T) {
	l := buttonLifecycle(t)
	l.WithdrawAt = func() *time.Time { v := at(11); return &v }()
	w := l.RunWindow()
	end := at(12)
	w.EndAt = &end
	next, err := l.WithRunWindow(w)
	if err != nil || !next.WithdrawAt.After(*next.FinishAt) {
		t.Fatalf("withdrawal %v finish %v err=%v", next.WithdrawAt, next.FinishAt, err)
	}
}
