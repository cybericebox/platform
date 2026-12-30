package event_test

import (
	"context"
	"errors"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventStageRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	calModel "github.com/cybericebox/platform/backend/internal/model/resourceCalendar"
	resourcesModel "github.com/cybericebox/platform/backend/internal/model/resources"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// buttonEvent puts the stand fixture's event in the button mode: the plan is [start, finish], the countdown is given.
func (f *standFixture) buttonEvent(t *testing.T, start, finish time.Duration, countdown int) {
	t.Helper()
	f.shiftLifecycle(t, start, finish)
	if _, err := f.db.Pool.Exec(context.Background(), `UPDATE events SET start_mode = 1, countdown_seconds = $2 WHERE id = $1`, f.eventID, countdown); err != nil {
		t.Fatal(err)
	}
	f.onePart(t)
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
	// the log has the start (with the reason it was allowed), the cancel and the second start, newest first
	items := f.journal(t, event.JournalFilter{Actions: []string{"run"}})
	if len(items) != 3 || items[0].Action != "run.started" || items[1].Action != "run.cancelled" || items[2].Action != "run.started" || items[0].ActorID != f.ownerID {
		t.Fatalf("journal of the run: %+v", items)
	}
	if after := strings.ReplaceAll(string(items[2].After), " ", ""); !strings.Contains(after, `"start_anyway":true`) || !strings.Contains(after, `"stands_not_ready"`) {
		t.Fatalf("a start although not ready says so: %s", items[2].After)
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
	stages := eventStageRepo.New(f.db.Queries)
	for _, c := range []struct {
		left time.Duration
		late bool
	}{{500 * time.Millisecond, true}, {5 * time.Second, false}} {
		if _, err := f.db.Pool.Exec(ctx, `UPDATE event_stages SET started_at = clock_timestamp() + $2 * interval '1 millisecond' WHERE event_id = $1`, f.eventID, c.left.Milliseconds()); err != nil {
			t.Fatal(err)
		}
		parts, err := stages.List(ctx, f.eventID)
		if err != nil {
			t.Fatal(err)
		}
		back := parts[0].WithWindow(eventModel.RunWindow{StartMode: eventModel.StartByButton, StartAt: *parts[0].PlannedOpensAt, EndAt: parts[0].PlannedClosesAt}, time.Now())
		if _, err = stages.UpdateGuarded(ctx, back, eventStageRepo.StageGuard{Cancel: true}); (err != nil) != c.late {
			t.Fatalf("left=%v: err=%v", c.left, err)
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
	f.onePart(t)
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
	if items := f.journal(t, event.JournalFilter{Actions: []string{"run.extended"}}); len(items) != 1 || !strings.Contains(strings.ReplaceAll(string(items[0].After), " ", ""), `"minutes":30`) {
		t.Fatalf("journal of the extension: %+v", items)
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
	f.buttonEvent(t, -time.Minute, 30*time.Minute, 0)
	e, err := f.uc.GetEventLifecycle(ctx, f.eventID)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = f.db.Pool.Exec(ctx, `UPDATE events SET available_from = publish_at - interval '1 hour'`); err != nil {
		t.Fatal(err)
	}
	start := e.StartAt
	if _, err = f.uc.CreateEventStage(ctx, f.eventID, event.CreateStageInput{Name: "Duel", Kind: eventModel.StageKindAttackDefense, OpensAt: start.Add(time.Hour), ClosesAt: partEnd(start.Add(2 * time.Hour))}); !f.is(err, eventModel.ErrEventStageKindUnsupported.Err()) {
		t.Fatalf("attack-defense must be refused for now: %v", err)
	}
	part, err := f.uc.CreateEventStage(ctx, f.eventID, event.CreateStageInput{Name: "Part one", StartMode: eventModel.StartByButton, OpensAt: start.Add(time.Hour), ClosesAt: partEnd(start.Add(2 * time.Hour))})
	if err != nil || part.StartMode != eventModel.StartByButton {
		t.Fatalf("part=%+v err=%v", part, err)
	}
	if _, err = f.uc.PressRun(ctx, f.eventID, event.RunPressInput{PartID: &part.ID, StartAnyway: true}, f.ownerID); !f.is(err, eventModel.ErrEventRunNotStartable.Err()) {
		t.Fatalf("the event has not started: %v", err)
	}
	if _, err = f.uc.PressRun(ctx, f.eventID, event.RunPressInput{StartAnyway: true}, f.ownerID); err != nil {
		t.Fatal(err)
	}
	f.endFirstPart(t, part.ID)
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
	if err != nil {
		t.Fatal(err)
	}
	if back := f.partView(t, cancelled, part.ID); back.Phase != event.RunWaiting || !back.StartAt.Equal(part.OpensAt) || !back.EndAt.Equal(*part.ClosesAt) {
		t.Fatalf("the part's plan comes back: %+v", back)
	}
}

// partFixture is a started button event with one part in the button mode (countdown 30 s), ready to be pressed.
func (f *standFixture) partFixture(t *testing.T) event.EventStageView {
	t.Helper()
	ctx := context.Background()
	f.buttonEvent(t, -time.Minute, 30*time.Minute, 0)
	if _, err := f.db.Pool.Exec(ctx, `UPDATE events SET available_from = publish_at - interval '1 hour'`); err != nil {
		t.Fatal(err)
	}
	if _, err := f.uc.PressRun(ctx, f.eventID, event.RunPressInput{StartAnyway: true}, f.ownerID); err != nil {
		t.Fatal(err)
	}
	e, err := f.uc.GetEventLifecycle(ctx, f.eventID)
	if err != nil {
		t.Fatal(err)
	}
	thirty := 30
	part, err := f.uc.CreateEventStage(ctx, f.eventID, event.CreateStageInput{Name: "Part", StartMode: eventModel.StartByButton, CountdownSeconds: &thirty,
		OpensAt: e.StartAt.Add(time.Hour), ClosesAt: partEnd(e.StartAt.Add(2 * time.Hour))})
	if err != nil {
		t.Fatal(err)
	}
	f.endFirstPart(t, part.ID)
	return part
}

func (f *standFixture) partView(t *testing.T, v event.RunStateView, id uuid.UUID) event.RunPartView {
	t.Helper()
	for _, p := range v.Parts {
		if p.PartID != nil && *p.PartID == id {
			return p
		}
	}
	t.Fatal("part not in the state")
	return event.RunPartView{}
}

// Two organizers pressing the button of one PART at once get one T0: the write carries "still unpressed" in the statement.
func TestRun_ConcurrentPressesOfAPartGiveOneT0(t *testing.T) {
	f := newStandFixture(t)
	ctx := context.Background()
	part := f.partFixture(t)
	var wg sync.WaitGroup
	var mu sync.Mutex
	starts := map[time.Time]int{}
	for range 6 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			v, err := f.uc.PressRun(ctx, f.eventID, event.RunPressInput{PartID: &part.ID, StartAnyway: true}, f.ownerID)
			if err != nil {
				t.Errorf("press: %v", err)
				return
			}
			mu.Lock()
			starts[*f.partView(t, v, part.ID).StartedAt]++
			mu.Unlock()
		}()
	}
	wg.Wait()
	if len(starts) != 1 {
		t.Fatalf("one T0 expected, got %v", starts)
	}
}

// Two extensions at once both count: the second is written against the row the first left.
func TestRun_ConcurrentExtensionsOfAPartAreNotLost(t *testing.T) {
	f := newStandFixture(t)
	ctx := context.Background()
	part := f.partFixture(t)
	var wg sync.WaitGroup
	for range 3 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if _, err := f.uc.ExtendRun(ctx, f.eventID, event.RunExtendInput{PartID: &part.ID, Minutes: 10}, f.ownerID); err != nil {
				t.Errorf("extend: %v", err)
			}
		}()
	}
	wg.Wait()
	v, err := f.uc.GetRunState(ctx, f.eventID)
	if err != nil {
		t.Fatal(err)
	}
	if got := f.partView(t, v, part.ID).EndAt; !got.Equal(part.ClosesAt.Add(30 * time.Minute)) {
		t.Fatalf("end = %v, want %v", got, part.ClosesAt.Add(30*time.Minute))
	}
}

// The event row changes between the read and the write of an extension (another organiser saves something): the
// attempt is repeated, not answered with "the part has ended".
func TestRun_ExtensionRetriesWhenTheEventChangedUnderIt(t *testing.T) {
	f := newStandFixture(t)
	ctx := context.Background()
	part := f.partFixture(t)
	// The sequence is not rolled back with the lost attempt, so only the first write meets the change.
	if _, err := f.db.Pool.Exec(ctx, `CREATE SEQUENCE stale_event_once;
		CREATE FUNCTION stale_event() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
			IF nextval('stale_event_once') = 1 THEN UPDATE events SET updated_at = clock_timestamp() WHERE id = NEW.event_id; END IF;
			RETURN NEW;
		END $$;
		CREATE TRIGGER stale_event AFTER UPDATE ON event_stages FOR EACH ROW EXECUTE FUNCTION stale_event();`); err != nil {
		t.Fatal(err)
	}
	v, err := f.uc.ExtendRun(ctx, f.eventID, event.RunExtendInput{PartID: &part.ID, Minutes: 10}, f.ownerID)
	if err != nil {
		t.Fatalf("extend: %v", err)
	}
	if got := f.partView(t, v, part.ID).EndAt; !got.Equal(part.ClosesAt.Add(10 * time.Minute)) {
		t.Fatalf("end = %v, want %v", got, part.ClosesAt.Add(10*time.Minute))
	}
}

// The end is checked in the statement by the database clock: an end that has passed is not moved, however the row was read.
func TestRun_ExtensionOfWhatEndedWritesNothing(t *testing.T) {
	f := newStandFixture(t)
	ctx := context.Background()
	part := f.partFixture(t)
	stages := eventStageRepo.New(f.db.Queries)
	read, err := stages.Get(ctx, f.eventID, part.ID)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = f.db.Pool.Exec(ctx, `UPDATE event_stages SET opens_at = clock_timestamp() - interval '3 hours', closes_at = clock_timestamp() - interval '2 hours' WHERE event_id = $1 AND id <> $2`, f.eventID, part.ID); err != nil {
		t.Fatal(err)
	}
	if _, err = f.db.Pool.Exec(ctx, `UPDATE event_stages SET closes_at = clock_timestamp() - interval '1 second', opens_at = clock_timestamp() - interval '1 hour' WHERE id = $1`, part.ID); err != nil {
		t.Fatal(err)
	}
	later := read.ClosesAt.Add(time.Hour)
	read.ClosesAt = &later
	if _, err = stages.UpdateGuarded(ctx, read, eventStageRepo.StageGuard{RequireOpen: true}); err == nil {
		t.Fatal("a part that has ended must not be extended by the statement")
	}
}

// laboratoryGate is the resource calendar as the event use case sees it, with a way to fail.
type laboratoryGate struct {
	checkErr error
	failing  atomic.Bool // the laboratory does not answer
	fits     atomic.Int32
	onFit    func()
}

func (*laboratoryGate) HoldsForAllTeams(context.Context, uuid.UUID, resourcesModel.Amount, int, resourcesModel.Amount) error {
	return nil
}

func (g *laboratoryGate) RunWithReservation(context.Context, uuid.UUID, eventModel.Lifecycle, uuid.UUID, func(context.Context, any) error) (bool, error) {
	if g.checkErr != nil {
		return true, g.checkErr
	}
	return false, nil
}

func (g *laboratoryGate) CheckEventReservationFit(context.Context, uuid.UUID, eventModel.Lifecycle, uuid.UUID) error {
	return g.checkErr
}

func (g *laboratoryGate) FitEventReservation(context.Context, uuid.UUID, uuid.UUID) (bool, error) {
	g.fits.Add(1)
	if g.onFit != nil {
		g.onFit()
	}
	if g.failing.Load() {
		return false, errors.New("the laboratory does not answer")
	}
	return true, nil
}

// No room in the laboratory: the press is refused BEFORE anything is written, nobody sees a countdown.
func TestRun_NoRoomRefusesBeforeTheWrite(t *testing.T) {
	f := newStandFixture(t)
	ctx := context.Background()
	f.buttonEvent(t, -time.Minute, 2*time.Hour, 30)
	f.uc.SetResourceGate(&laboratoryGate{checkErr: calModel.ErrReservationConflict.Err()})
	if _, err := f.uc.PressRun(ctx, f.eventID, event.RunPressInput{StartAnyway: true}, f.ownerID); !f.is(err, eventModel.ErrEventRunNoCapacity.Err()) {
		t.Fatalf("no room: %v", err)
	}
	var started *time.Time
	if err := f.db.Pool.QueryRow(ctx, `SELECT started_at FROM events WHERE id = $1`, f.eventID).Scan(&started); err != nil || started != nil {
		t.Fatalf("nothing is written: started=%v err=%v", started, err)
	}
}

// The laboratory fails after the press and the organizer's connection is gone: the answer is the state with the running
// countdown, the same T0; the background sync brings the reservation to the schedule.
func TestRun_AfterTheCommitNothingTurnsTheStartIntoAnError(t *testing.T) {
	f := newStandFixture(t)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	f.buttonEvent(t, -time.Minute, 2*time.Hour, 30)
	gate := &laboratoryGate{onFit: cancel}
	gate.failing.Store(true)
	f.uc.SetResourceGate(gate)
	v, err := f.uc.PressRun(ctx, f.eventID, event.RunPressInput{StartAnyway: true}, f.ownerID)
	if err != nil || v.Event.Phase != event.RunCountdown || v.Event.StartedAt == nil {
		t.Fatalf("the start stands: %+v err=%v", v.Event, err)
	}
	if gate.fits.Load() != 1 {
		t.Fatalf("the reservation was asked once, got %d", gate.fits.Load())
	}
	// the laboratory is back: the next pass of the sync repairs the reservation
	gate.failing.Store(false)
	f.pass(t)
	if gate.fits.Load() < 2 {
		t.Fatal("the background sync must repeat the reservation fit")
	}
	again, err := f.uc.GetRunState(context.Background(), f.eventID)
	if err != nil || !again.Event.StartedAt.Equal(*v.Event.StartedAt) {
		t.Fatalf("the same T0: %+v err=%v", again.Event, err)
	}
}

func (f *standFixture) boardRows(t *testing.T, team uuid.UUID) int {
	t.Helper()
	rows, err := f.db.Queries.ListTeamBoardChallenges(context.Background(), postgres.ListTeamBoardChallengesParams{EventTeamID: team, PublishedOnly: true, At: time.Now()})
	if err != nil {
		t.Fatal(err)
	}
	n := 0
	for _, row := range rows {
		if row.EventChallengeID == f.staticChallenge {
			n++
		}
	}
	return n
}

// A part with chosen teams opens only for them: the others see nothing of it on the board and cannot answer; "everybody"
// opens it for all again; the list is filled from the teams that took part in another part.
func TestParts_ChosenTeamsDecideWhoSeesAPart(t *testing.T) {
	f := newStandFixture(t)
	ctx := context.Background()
	part := f.partFixture(t)
	f.pass(t)
	if _, err := f.db.Pool.Exec(ctx, `UPDATE event_exercises SET stage_id = $2 WHERE id = $1`, f.setOf(t, f.staticChallenge), part.ID); err != nil {
		t.Fatal(err)
	}
	if f.boardRows(t, f.blueID) != 0 {
		t.Fatal("before the press the part is hidden")
	}
	if _, err := f.uc.PressRun(ctx, f.eventID, event.RunPressInput{PartID: &part.ID, StartAnyway: true}, f.ownerID); err != nil {
		t.Fatal(err)
	}
	if f.boardRows(t, f.blueID) != 0 || f.boardRows(t, f.redID) != 0 {
		t.Fatal("during the countdown nothing of the part is on any board")
	}
	// T0 has come
	if _, err := f.db.Pool.Exec(ctx, `UPDATE event_stages SET opens_at = clock_timestamp(), started_at = clock_timestamp() WHERE id = $1`, part.ID); err != nil {
		t.Fatal(err)
	}
	if f.boardRows(t, f.blueID) != 1 || f.boardRows(t, f.redID) != 1 {
		t.Fatal("a part for everybody is on every board")
	}
	// the part is open: taking blue out in the middle of the game needs the organizer's word, and the answer says who
	if _, err := f.uc.SetStageTeams(ctx, f.eventID, part.ID, event.SetStageTeamsInput{Mode: eventModel.ParticipantsChosen, TeamIDs: []uuid.UUID{f.redID}}, f.ownerID); !f.is(err, eventModel.ErrEventStageTeamsConfirm.Err()) {
		t.Fatalf("losing an open part needs a confirmation: %v", err)
	}
	if f.boardRows(t, f.blueID) != 1 {
		t.Fatal("a refused change writes nothing")
	}
	// teams that are not of the event are refused with nothing written
	if _, err := f.uc.SetStageTeams(ctx, f.eventID, part.ID, event.SetStageTeamsInput{Mode: eventModel.ParticipantsChosen, TeamIDs: []uuid.UUID{f.redID, uuid.Must(uuid.NewV7())}, Confirm: true}, f.ownerID); !f.is(err, eventModel.ErrEventStageTeamsUnknown.Err()) {
		t.Fatalf("an unknown team is refused: %v", err)
	}
	if f.boardRows(t, f.blueID) != 1 || f.boardRows(t, f.redID) != 1 {
		t.Fatal("a refused change writes nothing")
	}
	view, err := f.uc.SetStageTeams(ctx, f.eventID, part.ID, event.SetStageTeamsInput{Mode: eventModel.ParticipantsChosen, TeamIDs: []uuid.UUID{f.redID}, Note: "finalists", Confirm: true}, f.ownerID)
	if err != nil || view.Mode != eventModel.ParticipantsChosen || len(view.Teams) != 1 || view.Teams[0].TeamID != f.redID || view.Count != 1 ||
		view.Teams[0].ReasonCode != "manual" || view.Teams[0].Note != "finalists" {
		t.Fatalf("chosen: %+v err=%v", view, err)
	}
	if f.boardRows(t, f.redID) != 1 || f.boardRows(t, f.blueID) != 0 {
		t.Fatal("a team that is not on the list sees nothing of the part")
	}
	// the submission gate judges the part for the team too
	acc, err := f.db.Queries.GetTeamTaskAccessFacts(ctx, postgres.GetTeamTaskAccessFactsParams{EventTeamID: f.blueID, EventChallengeID: f.staticChallenge, At: time.Now()})
	if err != nil || acc.StagePhase != int16(eventModel.StagePhaseUpcoming) {
		t.Fatalf("the gate for an excluded team: %+v err=%v", acc, err)
	}
	acc, err = f.db.Queries.GetTeamTaskAccessFacts(ctx, postgres.GetTeamTaskAccessFactsParams{EventTeamID: f.redID, EventChallengeID: f.staticChallenge, At: time.Now()})
	if err != nil || acc.StagePhase != int16(eventModel.StagePhaseOpen) {
		t.Fatalf("the gate for a chosen team: %+v err=%v", acc, err)
	}
	// who took part: red answers a task of the part; the next part takes the teams that did
	var teamChallenge uuid.UUID
	if err = f.db.Pool.QueryRow(ctx, `SELECT id FROM team_challenges WHERE event_team_id = $1 AND event_challenge_id = $2`, f.redID, f.staticChallenge).Scan(&teamChallenge); err != nil {
		t.Fatal(err)
	}
	now := time.Now()
	if _, err = f.db.Queries.CreateChallengeAttempt(ctx, postgres.CreateChallengeAttemptParams{ID: uuid.Must(uuid.NewV7()), EventID: f.eventID, EventTeamID: f.redID,
		TeamChallengeID: teamChallenge, UserID: f.ownerID, Answer: "ICE{no}", ReceivedAt: now, CreatedAt: now}); err != nil {
		t.Fatal(err)
	}
	e, err := f.uc.GetEventLifecycle(ctx, f.eventID)
	if err != nil {
		t.Fatal(err)
	}
	next, err := f.uc.CreateEventStage(ctx, f.eventID, event.CreateStageInput{Name: "Final", OpensAt: e.StartAt.Add(150 * time.Minute), ClosesAt: partEnd(e.StartAt.Add(170 * time.Minute))})
	if err != nil {
		t.Fatal(err)
	}
	// The preview names who took part and writes nothing; it takes one part and no rating rule.
	preview, err := f.uc.PreviewStageTeamsFromRating(ctx, f.eventID, next.ID, event.RatingPreviewInput{FromPartID: &part.ID, TookPart: true})
	if err != nil || len(preview.Teams) != 1 || preview.Teams[0].TeamID != f.redID || preview.Teams[0].Name == "" || preview.Total != 1 {
		t.Fatalf("who took part: %+v err=%v", preview, err)
	}
	for _, in := range []event.RatingPreviewInput{{TookPart: true}, {FromPartID: &part.ID, TookPart: true, Top: 1}} {
		if _, err = f.uc.PreviewStageTeamsFromRating(ctx, f.eventID, next.ID, in); !f.is(err, eventModel.ErrEventRatingPreview.Err()) {
			t.Fatalf("who took part needs one part and no rule: %+v err=%v", in, err)
		}
	}
	if before, listErr := f.uc.GetStageTeams(ctx, f.eventID, next.ID); listErr != nil || before.Mode != eventModel.ParticipantsEverybody || len(before.Teams) != 0 {
		t.Fatalf("a preview wrote: %+v err=%v", before, listErr)
	}
	copied, err := f.uc.CopyStageTeams(ctx, f.eventID, next.ID, event.CopyStageTeamsInput{FromPartID: part.ID, TookPartOnly: true}, f.ownerID)
	if err != nil || len(copied.Teams) != 1 || copied.Teams[0].ReasonCode != "took_part" || copied.Teams[0].TeamID != f.redID || copied.Mode != eventModel.ParticipantsChosen {
		t.Fatalf("copied: %+v err=%v", copied, err)
	}
	if _, err = f.uc.CopyStageTeams(ctx, f.eventID, next.ID, event.CopyStageTeamsInput{FromPartID: next.ID}, f.ownerID); !f.is(err, eventModel.ErrEventStageInvalid.Err()) {
		t.Fatalf("a part cannot be copied from itself: %v", err)
	}
	if items := f.journal(t, event.JournalFilter{Actions: []string{"stage.teams_changed"}}); len(items) != 2 || items[0].ObjectID != next.ID && items[1].ObjectID != next.ID {
		t.Fatalf("journal of the teams: %+v", items)
	}
	all, err := f.uc.SetStageTeams(ctx, f.eventID, part.ID, event.SetStageTeamsInput{Mode: eventModel.ParticipantsEverybody}, f.ownerID)
	if err != nil || len(all.Teams) != 0 || f.boardRows(t, f.blueID) != 1 {
		t.Fatalf("everybody again: %+v err=%v", all, err)
	}
}

// The revision of the run moves when a big task is opened by the button or its place changes: the participants learn of it
// through the stream of the run.
func TestRun_RevisionCountsTheOpeningOfABigTask(t *testing.T) {
	f := newStandFixture(t)
	ctx := context.Background()
	set := f.setOf(t, f.staticChallenge)
	repo := eventRepo.New(f.db.Queries)
	revision := func() string {
		t.Helper()
		r, _, err := repo.RunRevision(ctx, f.eventID)
		if err != nil {
			t.Fatal(err)
		}
		return r
	}
	before := revision()
	if _, err := f.db.Pool.Exec(ctx, `UPDATE event_exercises SET open_mode = 2 WHERE id = $1`, set); err != nil {
		t.Fatal(err)
	}
	byButton := revision()
	if byButton == before {
		t.Fatal("a change of the place of a big task must move the revision")
	}
	if _, err := f.db.Pool.Exec(ctx, `UPDATE event_exercises SET opened_at = clock_timestamp() WHERE id = $1`, set); err != nil {
		t.Fatal(err)
	}
	if revision() == byButton {
		t.Fatal("the opening of a big task by the button must move the revision")
	}
}
