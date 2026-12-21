package event_test

import (
	"context"
	"sync"
	"testing"
	"time"

	"github.com/cybericebox/backend/internal/delivery/repository/eventRepo"
	eventModel "github.com/cybericebox/backend/internal/model/event"
	"github.com/cybericebox/backend/internal/useCase/event"
)

// buttonEvent puts the stand fixture's event in the button mode: the plan is [start, finish], the countdown is given.
func (f *standFixture) buttonEvent(t *testing.T, start, finish time.Duration, countdown int) {
	t.Helper()
	f.shiftLifecycle(t, start, finish)
	if _, err := f.db.Pool.Exec(context.Background(), `UPDATE events SET start_mode = 1, countdown_seconds = $2 WHERE id = $1`, f.eventID, countdown); err != nil {
		t.Fatal(err)
	}
}

func (f *standFixture) dbNow(t *testing.T) time.Time {
	t.Helper()
	var now time.Time
	if err := f.db.Pool.QueryRow(context.Background(), `SELECT clock_timestamp()`).Scan(&now); err != nil {
		t.Fatal(err)
	}
	return now
}

func near(a, b time.Time, d time.Duration) bool { return a.Sub(b) < d && b.Sub(a) < d }

// The button: before the press nothing started even though the plan has passed; the press writes T0 over the start and
// keeps the plan; a second press gives the same T0; the cancel brings the plan back.
func TestRun_PressCancelKeepsThePlan(t *testing.T) {
	f := newStandFixture(t)
	ctx := context.Background()
	f.buttonEvent(t, -time.Minute, 2*time.Hour, 30)
	var started bool
	if err := f.db.Pool.QueryRow(ctx, `SELECT event_started(start_at, start_mode, started_at, now()) FROM events WHERE id = $1`, f.eventID).Scan(&started); err != nil || started {
		t.Fatalf("an unpressed button event whose plan passed has not started: started=%v err=%v", started, err)
	}
	state, err := f.uc.GetRunState(ctx, f.eventID)
	if err != nil || state.Event.Phase != event.RunWaiting || state.Event.Press == nil {
		t.Fatalf("state=%+v err=%v", state.Event, err)
	}
	duration := state.Event.EndAt.Sub(state.Event.StartAt)
	if got := state.Event.Press.EndKeepDuration.Sub(state.Event.Press.T0); got != duration {
		t.Fatalf("keeping the duration: %v, want %v", got, duration)
	}
	if !state.Event.Press.EndKeepEnd.Equal(*state.Event.EndAt) {
		t.Fatalf("keeping the end: %v, want %v", state.Event.Press.EndKeepEnd, state.Event.EndAt)
	}
	plan := state.Event.StartAt

	pressed, err := f.uc.PressRun(ctx, f.eventID, event.RunPressInput{StartAnyway: true}, f.ownerID)
	if err != nil {
		t.Fatal(err)
	}
	ev := pressed.Event
	if ev.Phase != event.RunCountdown || ev.StartedAt == nil || !ev.StartAt.Equal(*ev.StartedAt) || ev.PlannedStartAt == nil || !ev.PlannedStartAt.Equal(plan) || !ev.CanCancel {
		t.Fatalf("pressed: %+v", ev)
	}
	if !near(ev.StartAt, pressed.Now.Add(30*time.Second), 5*time.Second) {
		t.Fatalf("T0 = %v, now = %v", ev.StartAt, pressed.Now)
	}
	if got := ev.EndAt.Sub(ev.StartAt); got != duration {
		t.Fatalf("the duration is kept: %v, want %v", got, duration)
	}
	again, err := f.uc.PressRun(ctx, f.eventID, event.RunPressInput{StartAnyway: true}, f.ownerID)
	if err != nil || !again.Event.StartedAt.Equal(*ev.StartedAt) {
		t.Fatalf("a second press gives the same T0: %+v err=%v", again.Event, err)
	}
	cancelled, err := f.uc.CancelRun(ctx, f.eventID, event.RunPartInput{}, f.ownerID)
	if err != nil || cancelled.Event.Phase != event.RunWaiting || cancelled.Event.StartedAt != nil || !cancelled.Event.StartAt.Equal(plan) {
		t.Fatalf("cancelled: %+v err=%v", cancelled.Event, err)
	}
	if _, err = f.uc.CancelRun(ctx, f.eventID, event.RunPartInput{}, f.ownerID); !f.is(err, eventModel.ErrEventRunNotPressed.Err()) {
		t.Fatalf("nothing to take back: %v", err)
	}
	keep, err := f.uc.PressRun(ctx, f.eventID, event.RunPressInput{KeepEnd: true, StartAnyway: true}, f.ownerID)
	if err != nil || !keep.Event.EndAt.Equal(*state.Event.EndAt) {
		t.Fatalf("keeping the end time: %+v err=%v", keep.Event, err)
	}
}

// Cancel and T0 cannot both happen: the write checks the database clock under the row lock.
func TestRun_CancelNeedsMoreThanASecondByTheDatabaseClock(t *testing.T) {
	f := newStandFixture(t)
	ctx := context.Background()
	f.buttonEvent(t, -time.Minute, 2*time.Hour, 0)
	if _, err := f.uc.PressRun(ctx, f.eventID, event.RunPressInput{StartAnyway: true}, f.ownerID); err != nil {
		t.Fatal(err)
	}
	if _, err := f.uc.CancelRun(ctx, f.eventID, event.RunPartInput{}, f.ownerID); !f.is(err, eventModel.ErrEventRunCancelTooLate.Err()) {
		t.Fatalf("T0 has come: %v", err)
	}
	// the statement itself: half a second left is too late, five seconds is fine
	repo := eventRepo.New(f.db.Queries)
	for _, c := range []struct {
		left time.Duration
		want int64
	}{{500 * time.Millisecond, 0}, {5 * time.Second, 1}} {
		if _, err := f.db.Pool.Exec(ctx, `UPDATE events SET started_at = clock_timestamp() + $2 * interval '1 millisecond' WHERE id = $1`, f.eventID, c.left.Milliseconds()); err != nil {
			t.Fatal(err)
		}
		e, err := repo.GetByID(ctx, f.eventID)
		if err != nil {
			t.Fatal(err)
		}
		back, err := e.Lifecycle.WithRunWindow(eventModel.RunWindow{StartMode: eventModel.StartByButton, StartAt: *e.Lifecycle.PlannedStartAt, EndAt: e.Lifecycle.PlannedFinishAt, CountdownSeconds: 0})
		if err != nil {
			t.Fatal(err)
		}
		expected := e.UpdatedAt
		e.UpdateLifecycle(back, f.ownerID, expected.Add(time.Second))
		n, err := repo.UpdateRun(ctx, e, expected, true)
		if err != nil || n != c.want {
			t.Fatalf("left=%v: rows=%d err=%v, want %d", c.left, n, err, c.want)
		}
	}
}

// Two organizers pressing at once get one T0.
func TestRun_ConcurrentPressesGiveOneT0(t *testing.T) {
	f := newStandFixture(t)
	ctx := context.Background()
	f.buttonEvent(t, -time.Minute, 2*time.Hour, 30)
	var wg sync.WaitGroup
	var mu sync.Mutex
	starts := map[time.Time]int{}
	for range 6 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			v, err := f.uc.PressRun(ctx, f.eventID, event.RunPressInput{StartAnyway: true}, f.ownerID)
			if err != nil {
				t.Errorf("press: %v", err)
				return
			}
			mu.Lock()
			starts[*v.Event.StartedAt]++
			mu.Unlock()
		}()
	}
	wg.Wait()
	if len(starts) != 1 {
		t.Fatalf("one T0 expected, got %v", starts)
	}
}

// Machines or tasks that are not ready refuse the press with the list; the organizer may start anyway.
func TestRun_NotReadyRefusesUnlessStartAnyway(t *testing.T) {
	f := newStandFixture(t)
	ctx := context.Background()
	f.buttonEvent(t, -time.Minute, 2*time.Hour, 30)
	if _, err := f.db.Pool.Exec(ctx, `UPDATE event_challenges SET published = false`); err != nil {
		t.Fatal(err)
	}
	if _, err := f.uc.PressRun(ctx, f.eventID, event.RunPressInput{}, f.ownerID); !f.is(err, eventModel.ErrEventRunNotReady.Err()) {
		t.Fatalf("not ready must refuse: %v", err)
	}
	v, err := f.uc.PressRun(ctx, f.eventID, event.RunPressInput{StartAnyway: true}, f.ownerID)
	if err != nil || v.Event.StartedAt == nil {
		t.Fatalf("start anyway: %+v err=%v", v.Event, err)
	}
}

func TestRun_ExtendMovesTheEndOnly(t *testing.T) {
	f := newStandFixture(t)
	ctx := context.Background()
	f.shiftLifecycle(t, -10*time.Minute, time.Hour)
	before, err := f.uc.GetRunState(ctx, f.eventID)
	if err != nil || before.Event.Phase != event.RunOpen {
		t.Fatalf("state=%+v err=%v", before.Event, err)
	}
	for _, minutes := range []int{0, -5, eventModel.MaxExtendMinutes + 1} {
		if _, err = f.uc.ExtendRun(ctx, f.eventID, event.RunExtendInput{Minutes: minutes}, f.ownerID); !f.is(err, eventModel.ErrEventRunExtendInvalid.Err()) {
			t.Fatalf("%d minutes: %v", minutes, err)
		}
	}
	after, err := f.uc.ExtendRun(ctx, f.eventID, event.RunExtendInput{Minutes: 30}, f.ownerID)
	if err != nil || after.Event.EndAt.Sub(*before.Event.EndAt) != 30*time.Minute || !after.Event.StartAt.Equal(before.Event.StartAt) {
		t.Fatalf("extended: %+v err=%v", after.Event, err)
	}
	f.shiftLifecycle(t, -2*time.Hour, -time.Hour)
	if _, err = f.uc.ExtendRun(ctx, f.eventID, event.RunExtendInput{Minutes: 30}, f.ownerID); !f.is(err, eventModel.ErrEventRunEnded.Err()) {
		t.Fatalf("what is over is not reopened: %v", err)
	}
}

// A part has its own button; the event must run first; a part of the type Attack-Defense is refused for now.
func TestRun_PartButton(t *testing.T) {
	f := newStandFixture(t)
	ctx := context.Background()
	f.buttonEvent(t, -time.Minute, 3*time.Hour, 0)
	e, err := f.uc.GetEventLifecycle(ctx, f.eventID)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = f.db.Pool.Exec(ctx, `UPDATE events SET available_from = publish_at - interval '1 hour'`); err != nil {
		t.Fatal(err)
	}
	start := e.StartAt
	if _, err = f.uc.CreateEventStage(ctx, f.eventID, event.CreateStageInput{Name: "Duel", Kind: eventModel.StageKindAttackDefense, OpensAt: start.Add(time.Hour), ClosesAt: start.Add(2 * time.Hour)}); !f.is(err, eventModel.ErrEventStageKindUnsupported.Err()) {
		t.Fatalf("attack-defense must be refused for now: %v", err)
	}
	part, err := f.uc.CreateEventStage(ctx, f.eventID, event.CreateStageInput{Name: "Part one", StartMode: eventModel.StartByButton, OpensAt: start.Add(time.Hour), ClosesAt: start.Add(2 * time.Hour)})
	if err != nil || part.StartMode != eventModel.StartByButton {
		t.Fatalf("part=%+v err=%v", part, err)
	}
	if _, err = f.uc.PressRun(ctx, f.eventID, event.RunPressInput{PartID: &part.ID, StartAnyway: true}, f.ownerID); !f.is(err, eventModel.ErrEventRunNotStartable.Err()) {
		t.Fatalf("the event has not started: %v", err)
	}
	if _, err = f.uc.PressRun(ctx, f.eventID, event.RunPressInput{StartAnyway: true}, f.ownerID); err != nil {
		t.Fatal(err)
	}
	time.Sleep(50 * time.Millisecond)
	v, err := f.uc.PressRun(ctx, f.eventID, event.RunPressInput{PartID: &part.ID, StartAnyway: true}, f.ownerID)
	if err != nil {
		t.Fatal(err)
	}
	var got *event.RunPartView
	for i := range v.Parts {
		if v.Parts[i].PartID != nil && *v.Parts[i].PartID == part.ID {
			got = &v.Parts[i]
		}
	}
	if got == nil || got.StartedAt == nil || got.PlannedStartAt == nil || !got.PlannedStartAt.Equal(part.OpensAt) || got.EndAt.Sub(got.StartAt) != time.Hour {
		t.Fatalf("part after the press: %+v", got)
	}
	var phase int16
	if err = f.db.Pool.QueryRow(ctx, `SELECT event_part_phase(opens_at, closes_at, start_mode, started_at, now()) FROM event_stages WHERE id = $1`, part.ID).Scan(&phase); err != nil || phase != int16(eventModel.StagePhaseUpcoming) {
		t.Fatalf("during the countdown the part is not open yet: phase=%d err=%v", phase, err)
	}
	cancelled, err := f.uc.CancelRun(ctx, f.eventID, event.RunPartInput{PartID: &part.ID}, f.ownerID)
	if err != nil || cancelled.Parts[0].Phase != event.RunWaiting || !cancelled.Parts[0].StartAt.Equal(part.OpensAt) || !cancelled.Parts[0].EndAt.Equal(part.ClosesAt) {
		t.Fatalf("the part's plan comes back: %+v err=%v", cancelled.Parts, err)
	}
}
