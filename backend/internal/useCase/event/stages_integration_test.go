package event_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

func (f *standFixture) setOf(t *testing.T, challenge uuid.UUID) uuid.UUID {
	t.Helper()
	var set uuid.UUID
	if err := f.db.Pool.QueryRow(context.Background(), `SELECT event_exercise_id FROM event_challenges WHERE id = $1`, challenge).Scan(&set); err != nil {
		t.Fatal(err)
	}
	return set
}

func (f *standFixture) stageTimes(t *testing.T, id uuid.UUID, opens, closes time.Time) {
	t.Helper()
	if _, err := f.db.Pool.Exec(context.Background(), `UPDATE event_stages SET opens_at = $2, closes_at = $3 WHERE id = $1`, id, opens, closes); err != nil {
		t.Fatal(err)
	}
}

func (f *standFixture) is(err error, want error) bool { return errors.Is(err, want) }

// The stage lifecycle through the use case: where a new stage lands, what each state allows, and how
// each explicit window remains independent of its neighbors and the event schedule.
func TestEventStages_CreateEditDeleteWithIndependentWindows(t *testing.T) {
	f := newStandFixture(t)
	ctx := context.Background()
	// the fixture publishes before the event becomes available; a lifecycle edit needs a consistent row
	if _, err := f.db.Pool.Exec(ctx, `UPDATE events SET available_from = publish_at - interval '1 hour'`); err != nil {
		t.Fatal(err)
	}
	e, err := f.uc.GetEventLifecycle(ctx, f.eventID)
	if err != nil {
		t.Fatal(err)
	}
	start := e.StartAt

	one, err := f.uc.CreateEventStage(ctx, f.eventID, event.CreateStageInput{Name: "One", OpensAt: start.Add(time.Minute), ClosesAt: partEnd(start.Add(2 * time.Minute))})
	if err != nil {
		t.Fatal(err)
	}
	if !one.OpensAt.Equal(start.Add(time.Minute).Truncate(time.Microsecond)) || !one.ClosesAt.Equal(start.Add(2*time.Minute).Truncate(time.Microsecond)) || !one.First || !one.Last || one.State != eventModel.StageUpcoming {
		t.Fatalf("the first stage keeps its explicit window: %+v", one)
	}
	two, err := f.uc.CreateEventStage(ctx, f.eventID, event.CreateStageInput{Name: "Two", OpensAt: start.Add(time.Hour), ClosesAt: partEnd(start.Add(90 * time.Minute))})
	if err != nil {
		t.Fatal(err)
	}
	stages, err := f.uc.ListEventStages(ctx, f.eventID)
	if err != nil || len(stages) != 2 || stages[0].ID != one.ID || stages[1].ID != two.ID {
		t.Fatalf("stages = %+v err=%v", stages, err)
	}
	if !stages[0].ClosesAt.Equal(start.Add(2*time.Minute).Truncate(time.Microsecond)) || !stages[1].ClosesAt.Equal(start.Add(90*time.Minute).Truncate(time.Microsecond)) || stages[0].Last || !stages[1].Last {
		t.Fatalf("adding a stage must not move either window: %+v", stages)
	}
	if _, err = f.uc.CreateEventStage(ctx, f.eventID, event.CreateStageInput{Name: "one", OpensAt: start.Add(90 * time.Minute), ClosesAt: partEnd(start.Add(100 * time.Minute))}); err == nil {
		t.Fatal("a duplicate name must be refused")
	}

	if one.DeployLeadMinutes <= 0 || two.DeployLeadMinutes <= 0 {
		t.Fatal("stage replies must retain the computed preparation lead")
	}
	// The first and last stages are editable without moving the event.
	ownOpen, ownClose := start.Add(3*time.Minute), start.Add(4*time.Minute)
	if _, err = f.uc.UpdateEventStage(ctx, f.eventID, one.ID, event.UpdateStageInput{OpensAt: &ownOpen, ClosesAt: &ownClose}); err != nil {
		t.Fatalf("first-stage dates: %v", err)
	}
	window, err := f.uc.GetEventLifecycle(ctx, f.eventID)
	if err != nil || !window.StartAt.Equal(ownOpen.Truncate(time.Microsecond)) || window.FinishAt == nil || !window.FinishAt.Equal(start.Add(90*time.Minute).Truncate(time.Microsecond)) {
		t.Fatalf("the event starts and ends with its parts: %+v err=%v", window, err)
	}
	third, err := f.uc.CreateEventStage(ctx, f.eventID, event.CreateStageInput{Name: "Three", OpensAt: start.Add(3 * time.Hour), ClosesAt: partEnd(start.Add(4 * time.Hour))})
	if err != nil {
		t.Fatalf("a later part: %v", err)
	}
	if err = f.uc.DeleteEventStage(ctx, f.eventID, third.ID); err != nil {
		t.Fatal(err)
	}
	if stages, _ = f.uc.ListEventStages(ctx, f.eventID); !stages[1].ClosesAt.Equal(start.Add(90 * time.Minute).Truncate(time.Microsecond)) {
		t.Fatalf("deleting the last stage must not retime its neighbor: %+v", stages)
	}

	// sets: free before the stage opens
	set := f.setOf(t, f.infraOne)
	view, err := f.uc.SetEventExerciseStage(ctx, f.eventID, set, &one.ID)
	if err != nil || view.StageID == nil || *view.StageID != one.ID {
		t.Fatalf("set stage: %+v err=%v", view, err)
	}
	if _, err = f.uc.SetEventExerciseStage(ctx, f.eventID, set, &two.ID); err != nil {
		t.Fatalf("between upcoming stages: %v", err)
	}
	if err = f.uc.DeleteEventStage(ctx, f.eventID, two.ID); !f.is(err, eventModel.ErrEventStageNotDeletable.Err()) {
		t.Fatalf("a stage with sets is not deletable: %v", err)
	}
	if _, err = f.uc.SetEventExerciseStage(ctx, f.eventID, set, nil); err != nil {
		t.Fatal(err)
	}

	// time passes: stage one opens, then closes
	f.shiftLifecycle(t, -time.Hour, 3*time.Hour)
	now := time.Now()
	end := now.Add(3 * time.Hour).Truncate(time.Microsecond)
	f.stageTimes(t, one.ID, now.Add(-time.Hour), now.Add(10*time.Minute))
	f.stageTimes(t, two.ID, now.Add(10*time.Minute), end)
	if _, err = f.uc.SetEventExerciseStage(ctx, f.eventID, set, &one.ID); err != nil {
		t.Fatalf("adding a set to an open stage must work: %v", err)
	}
	if _, err = f.uc.SetEventExerciseStage(ctx, f.eventID, set, nil); !f.is(err, eventModel.ErrEventStageOpenedLocked.Err()) {
		t.Fatalf("nothing leaves an opened stage: %v", err)
	}
	if _, err = f.uc.SetEventExerciseStage(ctx, f.eventID, set, &two.ID); !f.is(err, eventModel.ErrEventStageOpenedLocked.Err()) {
		t.Fatalf("open -> anywhere is refused: %v", err)
	}
	if err = f.uc.DeleteEventStage(ctx, f.eventID, one.ID); !f.is(err, eventModel.ErrEventStageNotDeletable.Err()) {
		t.Fatalf("an opened stage is never deletable: %v", err)
	}
	opens := now.Add(-2 * time.Hour)
	if _, err = f.uc.UpdateEventStage(ctx, f.eventID, one.ID, event.UpdateStageInput{OpensAt: &opens}); !f.is(err, eventModel.ErrEventStageOpenedLocked.Err()) {
		t.Fatalf("an opened stage's opens_at is locked: %v", err)
	}
	renamed := "Warm-up"
	keep := false
	if got, updateErr := f.uc.UpdateEventStage(ctx, f.eventID, one.ID, event.UpdateStageInput{Name: &renamed, KeepReadable: &keep}); updateErr != nil || got.Name != renamed || got.KeepReadable {
		t.Fatalf("an open stage's name and keep-readable are editable: %+v err=%v", got, updateErr)
	}

	// "close now": the stage ends now, the next one does not start earlier; a closed stage is locked
	closed, err := f.uc.UpdateEventStage(ctx, f.eventID, one.ID, event.UpdateStageInput{CloseNow: true})
	if err != nil || closed.State != eventModel.StageClosed {
		t.Fatalf("close now: %+v err=%v", closed, err)
	}
	afterClose, lifecycleErr := f.uc.GetEventLifecycle(ctx, f.eventID)
	if lifecycleErr != nil || afterClose.FinishAt == nil || !afterClose.FinishAt.Equal(end) {
		t.Fatalf("stage close changed event finish: %+v err=%v", afterClose, lifecycleErr)
	}
	stages, _ = f.uc.ListEventStages(ctx, f.eventID)
	if !stages[1].OpensAt.Equal(now.Add(10 * time.Minute).Truncate(time.Microsecond)) {
		t.Fatalf("the next stage must not start earlier: %+v", stages[1])
	}
	button := eventModel.StartByButton
	if _, err = f.uc.UpdateEventStage(ctx, f.eventID, one.ID, event.UpdateStageInput{StartMode: &button}); !f.is(err, eventModel.ErrEventStageClosedLocked.Err()) {
		t.Fatalf("the start mode is locked once the stage closed: %v", err)
	}
	if _, err = f.uc.UpdateEventStage(ctx, f.eventID, one.ID, event.UpdateStageInput{Name: &renamed}); err != nil {
		t.Fatalf("a closed stage keeps its name editable: %v", err)
	}
	if _, err = f.uc.SetEventExerciseStage(ctx, f.eventID, f.setOf(t, f.staticChallenge), &one.ID); !f.is(err, eventModel.ErrEventStageClosedLocked.Err()) {
		t.Fatalf("a closed stage accepts nothing new: %v", err)
	}
	// the set's tasks of an opened stage cannot be detached
	if err = f.uc.DetachEventExercise(ctx, f.eventID, set, true, f.ownerID); !f.is(err, eventModel.ErrEventStageOpenedLocked.Err()) {
		t.Fatalf("detaching removes the set from an opened stage: %v", err)
	}
}

// Labs of a later stage deploy at opens_at minus the computed lead, the event-start barrier does not wait for
// them, and a set added to an open stage deploys at once.
func TestStandEngine_LaterStageLabsDeployAtTheirLead(t *testing.T) {
	f := newStandFixture(t)
	ctx := context.Background()
	e, err := f.uc.GetEventLifecycle(ctx, f.eventID)
	if err != nil {
		t.Fatal(err)
	}
	start := e.StartAt
	one, err := f.uc.CreateEventStage(ctx, f.eventID, event.CreateStageInput{Name: "One", OpensAt: start, ClosesAt: partEnd(start.Add(time.Hour))})
	if err != nil {
		t.Fatal(err)
	}
	two, err := f.uc.CreateEventStage(ctx, f.eventID, event.CreateStageInput{Name: "Two", OpensAt: start.Add(time.Hour), ClosesAt: e.FinishAt})
	if err != nil {
		t.Fatal(err)
	}
	set := f.setOf(t, f.infraOne)
	if _, err = f.uc.SetEventExerciseStage(ctx, f.eventID, set, &two.ID); err != nil {
		t.Fatal(err)
	}

	// before the event: the labs of the later stage are not due, so nothing deploys and the barrier does not wait
	f.pass(t)
	if len(f.agent.deployed) != 0 {
		t.Fatalf("the labs of a later stage must wait for their lead: %v", f.agent.deployed)
	}
	f.shiftLifecycle(t, -time.Minute, 3*time.Hour)
	now := time.Now()
	f.stageTimes(t, one.ID, now.Add(-time.Minute), now.Add(time.Hour))
	f.stageTimes(t, two.ID, now.Add(time.Hour), now.Add(3*time.Hour))
	f.pass(t)
	if len(f.agent.deployed) != 0 {
		t.Fatalf("an hour before stage two its labs are still not due: %v", f.agent.deployed)
	}
	view, err := f.uc.GetEventStands(ctx, f.eventID)
	if err != nil || !view.ChallengesOpened {
		t.Fatalf("the barrier must not wait for the labs of later stages: %+v err=%v", view, err)
	}
	f.assertStatuses(t, map[string]string{"": "ready", "Blue": "ready", "Red": "ready"})

	// inside the lead the labs deploy
	f.stageTimes(t, one.ID, now.Add(-time.Hour), now.Add(5*time.Minute))
	f.stageTimes(t, two.ID, now.Add(5*time.Minute), now.Add(3*time.Hour))
	f.pass(t)
	if len(f.agent.deployed) != 3 {
		t.Fatalf("within the lead the labs of stage two deploy (blue, red, moderators): %v", f.agent.deployed)
	}

	// stage two opens; a set added to it deploys at once (no lead)
	f.stageTimes(t, one.ID, now.Add(-time.Hour), now.Add(-time.Minute))
	f.stageTimes(t, two.ID, now.Add(-time.Minute), now.Add(3*time.Hour))
	added := f.attach(t, true)
	if _, err = f.uc.SetEventExerciseStage(ctx, f.eventID, f.setOf(t, added), &two.ID); err != nil {
		t.Fatalf("adding a set to an open stage: %v", err)
	}
	before := len(f.agent.deployed)
	f.pass(t)
	if len(f.agent.deployed) != before+3 {
		t.Fatalf("a set added to an open stage deploys at once: %d -> %d", before, len(f.agent.deployed))
	}
}

// The start and the end of an event are its parts'; the database is their only writer.
func TestEventWindowIsDerivedFromItsParts(t *testing.T) {
	f := newStandFixture(t)
	ctx := context.Background()
	if _, err := f.db.Pool.Exec(ctx, `UPDATE events SET available_from=publish_at-interval '1 hour', withdraw_at=finish_at+interval '5 hours' WHERE id=$1`, f.eventID); err != nil {
		t.Fatal(err)
	}
	e, err := f.uc.GetEventLifecycle(ctx, f.eventID)
	if err != nil {
		t.Fatal(err)
	}
	start := e.StartAt
	window := func(what string, from time.Time, to *time.Time) {
		t.Helper()
		var startAt time.Time
		var finishAt *time.Time
		if err := f.db.Pool.QueryRow(ctx, `SELECT start_at, finish_at FROM events WHERE id=$1`, f.eventID).Scan(&startAt, &finishAt); err != nil {
			t.Fatal(err)
		}
		if !startAt.Equal(from.Truncate(time.Microsecond)) || (finishAt == nil) != (to == nil) || to != nil && !finishAt.Equal(to.Truncate(time.Microsecond)) {
			t.Fatalf("%s: window = %v..%v, want %v..%v", what, startAt, finishAt, from, to)
		}
	}
	first, err := f.uc.CreateEventStage(ctx, f.eventID, event.CreateStageInput{OpensAt: start.Add(time.Minute), ClosesAt: partEnd(start.Add(time.Hour))})
	if err != nil {
		t.Fatal(err)
	}
	window("one part", start.Add(time.Minute), partEnd(start.Add(time.Hour)))
	last, err := f.uc.CreateEventStage(ctx, f.eventID, event.CreateStageInput{OpensAt: start.Add(2 * time.Hour)})
	if err != nil {
		t.Fatal(err)
	}
	window("an open last part ends at closing", start.Add(time.Minute), e.WithdrawAt)
	if _, err = f.uc.CreateEventStage(ctx, f.eventID, event.CreateStageInput{OpensAt: start.Add(3 * time.Hour), ClosesAt: partEnd(start.Add(4 * time.Hour))}); !f.is(err, eventModel.ErrEventStageEndRequired.Err()) {
		t.Fatalf("a part after an open one: %v", err)
	}
	// Hand writes of the derived columns do not stick.
	if _, err = f.db.Pool.Exec(ctx, `UPDATE events SET start_at=start_at+interval '7 minutes', finish_at=start_at+interval '8 minutes' WHERE id=$1`, f.eventID); err != nil {
		t.Fatal(err)
	}
	window("after a hand write", start.Add(time.Minute), e.WithdrawAt)
	// A change of a part alone reaches the event too.
	f.stageTimes(t, first.ID, start.Add(2*time.Minute), start.Add(time.Hour))
	window("a part moved by hand", start.Add(2*time.Minute), e.WithdrawAt)
	// Never closing and no end: the event never ends on its own.
	if _, err = f.uc.UpdateEventLifecycle(ctx, f.eventID, event.UpdateLifecycleInput{JoinPolicy: e.JoinPolicy, PublishAt: e.PublishAt}, f.ownerID); err != nil {
		t.Fatal(err)
	}
	window("endless", start.Add(2*time.Minute), nil)
	if err = f.uc.DeleteEventStage(ctx, f.eventID, last.ID); err != nil {
		t.Fatal(err)
	}
	window("the open part removed", start.Add(2*time.Minute), partEnd(start.Add(time.Hour)))
	if err = f.uc.DeleteEventStage(ctx, f.eventID, first.ID); !f.is(err, eventModel.ErrEventStageLast.Err()) {
		t.Fatalf("an event keeps a part: %v", err)
	}
}

func TestEventStageScheduleEditPreservesRecordedManualFinish(t *testing.T) {
	f := newStandFixture(t)
	ctx := context.Background()
	f.shiftLifecycle(t, -time.Hour, 2*time.Hour)
	actualFinish := time.Now().UTC().Add(-time.Minute).Truncate(time.Microsecond)
	if _, err := f.db.Pool.Exec(ctx, `UPDATE events SET available_from=publish_at-interval '1 hour', manual_finished_at=$2 WHERE id=$1`, f.eventID, actualFinish); err != nil {
		t.Fatal(err)
	}
	before, err := f.uc.GetEventLifecycle(ctx, f.eventID)
	if err != nil {
		t.Fatal(err)
	}
	finish := before.FinishAt.Add(time.Hour)
	withdraw := finish.Add(time.Hour)
	after, err := f.setSchedule(ctx, before, before.StartAt, &finish, &withdraw)
	if err != nil {
		t.Fatal(err)
	}
	var recorded *time.Time
	if err := f.db.Pool.QueryRow(ctx, `SELECT manual_finished_at FROM events WHERE id=$1`, f.eventID).Scan(&recorded); err != nil {
		t.Fatal(err)
	}
	if recorded == nil || !recorded.Equal(actualFinish) || after.Status != eventModel.LifecycleFinished {
		t.Fatalf("editing scheduled dates must not erase actual finish or reopen runtime: %+v", after)
	}
}

func TestCustomStageWindowsStayInsidePlatformAvailabilityWithoutScheduledFinish(t *testing.T) {
	f := newStandFixture(t)
	ctx := context.Background()
	if _, err := f.db.Pool.Exec(ctx, `UPDATE events SET available_from=publish_at-interval '1 hour' WHERE id=$1`, f.eventID); err != nil {
		t.Fatal(err)
	}
	lifecycle, err := f.uc.GetEventLifecycle(ctx, f.eventID)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = f.setSchedule(ctx, lifecycle, lifecycle.StartAt, partEnd(lifecycle.StartAt.Add(30*time.Minute)), nil); err != nil {
		t.Fatal(err)
	}
	platform, err := f.uc.GetEvent(ctx, f.eventID)
	if err != nil {
		t.Fatal(err)
	}
	archive := lifecycle.StartAt.Add(90 * time.Minute)
	if _, err = f.uc.UpdateEvent(ctx, f.eventID, event.UpdateEventInput{Tag: platform.Tag, Name: platform.Name, AvailableFrom: platform.AvailableFrom, ArchiveAt: archive}, f.ownerID); err != nil {
		t.Fatal(err)
	}
	late := archive.Add(time.Hour)
	if _, err = f.uc.CreateEventStage(ctx, f.eventID, event.CreateStageInput{Name: "Unreachable", OpensAt: archive.Add(time.Minute), ClosesAt: partEnd(late)}); !f.is(err, eventModel.ErrEventStageOutsideEvent.Err()) {
		t.Fatalf("a stage after platform archive must be refused: %v", err)
	}
	allowed, err := f.uc.CreateEventStage(ctx, f.eventID, event.CreateStageInput{Name: "Inside", OpensAt: lifecycle.StartAt.Add(time.Hour), ClosesAt: partEnd(archive)})
	if err != nil {
		t.Fatalf("stage closing exactly at archive is valid: %v", err)
	}
	if _, err = f.uc.UpdateEventStage(ctx, f.eventID, allowed.ID, event.UpdateStageInput{ClosesAt: &late}); !f.is(err, eventModel.ErrEventStageOutsideEvent.Err()) {
		t.Fatalf("stage edit cannot outlast availability: %v", err)
	}
	unchanged := event.UpdateLifecycleInput{JoinPolicy: lifecycle.JoinPolicy, PublishAt: lifecycle.PublishAt}
	if _, err = f.uc.UpdateEventLifecycle(ctx, f.eventID, unchanged, f.ownerID); err != nil {
		t.Fatalf("a schedule that never closes stays valid: %v", err)
	}
	if rows, err := f.uc.ListEventStages(ctx, f.eventID); err != nil || len(rows) != 2 || !rows[1].ClosesAt.Equal(archive.Truncate(time.Microsecond)) {
		t.Fatalf("archive must not become a source or retime a stage: %+v err=%v", rows, err)
	}
	smaller := archive.Add(-time.Minute)
	if _, err = f.uc.UpdateEvent(ctx, f.eventID, event.UpdateEventInput{Tag: platform.Tag, Name: platform.Name, AvailableFrom: platform.AvailableFrom, ArchiveAt: smaller}, f.ownerID); !f.is(err, eventModel.ErrEventDatesInvalid.Err()) {
		t.Fatalf("platform availability edit must not crop existing stage: %v", err)
	}
	current, err := f.uc.GetEvent(ctx, f.eventID)
	if err != nil || !current.ArchiveAt.Equal(archive.Truncate(time.Microsecond)) {
		t.Fatalf("rejected platform update changed availability: %+v err=%v", current, err)
	}
	// Historical/externally written rows are still loaded, but a lifecycle write must not accept an unreachable window.
	f.stageTimes(t, allowed.ID, allowed.OpensAt, late)
	if _, err = f.uc.UpdateEventLifecycle(ctx, f.eventID, unchanged, f.ownerID); !f.is(err, eventModel.ErrEventStageOutsideEvent.Err()) {
		t.Fatalf("lifecycle edit must enforce availability independently of optional finish: %v", err)
	}
	if rows, err := f.uc.ListEventStages(ctx, f.eventID); err != nil || !rows[1].ClosesAt.Equal(late.Truncate(time.Microsecond)) {
		t.Fatalf("validation must not rewrite historical timestamps: %+v err=%v", rows, err)
	}
}

type availabilityBeforeLockUOW struct {
	inner        postgres.IUnitOfWorker[event.IRepository]
	publishStage func() error
}

func (w availabilityBeforeLockUOW) UnitOfWork(ctx context.Context) (context.Context, event.IRepository, postgres.UoW, error) {
	txCtx, q, unit, err := w.inner.UnitOfWork(ctx)
	if err != nil {
		return txCtx, q, unit, err
	}
	if err = w.publishStage(); err != nil {
		unit.Restore()
		return txCtx, q, unit, err
	}
	return txCtx, q, unit, nil
}

func TestAdminAvailabilityChecksStagesPublishedAfterInitialEventRead(t *testing.T) {
	f := newStandFixture(t)
	ctx := context.Background()
	if _, err := f.db.Pool.Exec(ctx, `UPDATE events SET available_from=publish_at-interval '1 hour' WHERE id=$1`, f.eventID); err != nil {
		t.Fatal(err)
	}
	lifecycle, err := f.uc.GetEventLifecycle(ctx, f.eventID)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = f.setSchedule(ctx, lifecycle, lifecycle.StartAt, partEnd(lifecycle.StartAt.Add(20*time.Minute)), nil); err != nil {
		t.Fatal(err)
	}
	platform, err := f.uc.GetEvent(ctx, f.eventID)
	if err != nil {
		t.Fatal(err)
	}
	archive := lifecycle.StartAt.Add(time.Hour)
	staged := false
	uow := availabilityBeforeLockUOW{inner: postgres.NewUnitOfWorker[event.IRepository](postgres.NewUoWFactory(f.db.Pool)), publishStage: func() error {
		staged = true
		_, err := f.uc.CreateEventStage(ctx, f.eventID, event.CreateStageInput{Name: "Arrived before lock", OpensAt: lifecycle.StartAt.Add(30 * time.Minute), ClosesAt: partEnd(lifecycle.StartAt.Add(90 * time.Minute))})
		return err
	}}
	admin := event.NewEventUseCase(event.Dependencies{Repo: f.db.Queries, UoW: uow})
	if _, err = admin.UpdateEvent(ctx, f.eventID, event.UpdateEventInput{Tag: platform.Tag, Name: platform.Name, AvailableFrom: platform.AvailableFrom, ArchiveAt: archive}, f.ownerID); !f.is(err, eventModel.ErrEventModified.Err()) || !staged {
		t.Fatalf("availability validation must see stages committed after preliminary read: staged=%v err=%v", staged, err)
	}
	current, err := f.uc.GetEvent(ctx, f.eventID)
	if err != nil || !current.ArchiveAt.IsZero() {
		t.Fatalf("rejected availability edit changed event: %+v err=%v", current, err)
	}
}
