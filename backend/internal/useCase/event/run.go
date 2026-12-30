package event

import (
	"context"
	"errors"
	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"slices"
	"time"

	"github.com/gofrs/uuid"
	"github.com/rs/zerolog/log"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventStageRepo"
	repositoryTools "github.com/cybericebox/platform/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/platform/backend/internal/model"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventJournalModel "github.com/cybericebox/platform/backend/internal/model/eventJournal"
	calModel "github.com/cybericebox/platform/backend/internal/model/resourceCalendar"
	calendarUseCase "github.com/cybericebox/platform/backend/internal/useCase/resourceCalendar"
)

// The start by the button and the extension (parts of an event, wave 2). Every moment here comes from the clock of the
// DATABASE, never from the process: the countdown, the cancel window and the ends all count by one clock.

// RunPhase is where an event or a part stands in its run.
type RunPhase string

const (
	// RunWaiting: the start is by the button and it has not been pressed.
	RunWaiting RunPhase = "waiting"
	// RunUpcoming: the start is by the schedule and has not come.
	RunUpcoming RunPhase = "upcoming"
	// RunCountdown: the button was pressed, T0 has not come.
	RunCountdown RunPhase = "countdown"
	RunOpen      RunPhase = "open"
	RunClosed    RunPhase = "closed"
)

// RunPressPreview is what the press would do now: T0 and both resulting ends. A GET of the run state gives it before
// the press so the organizer chooses between keeping the duration and keeping the end time.
type RunPressPreview struct {
	T0 time.Time
	// EndKeepDuration is the end when the duration is kept (the default); EndKeepEnd when the end time is kept. Both nil
	// without an end.
	EndKeepDuration *time.Time
	EndKeepEnd      *time.Time
	// Shift is how far the start moves against the plan.
	Shift time.Duration
}

// RunPartView is the event itself (PartID nil) or one part in the run state.
type RunPartView struct {
	PartID           *uuid.UUID
	Name             string
	Kind             eventModel.StageKind
	StartMode        eventModel.StartMode
	Phase            RunPhase
	StartAt          time.Time
	EndAt            *time.Time
	StartedAt        *time.Time
	PlannedStartAt   *time.Time
	PlannedEndAt     *time.Time
	CountdownSeconds int
	// Press is set while the button can be pressed.
	Press *RunPressPreview
	// CanCancel: pressed, and more than a second is left before T0.
	CanCancel bool
}

// RunReadinessView says whether the machines and the tasks are ready for the press.
type RunReadinessView struct {
	Ready            bool
	UnpublishedTasks int
	// UnpublishedTaskNames are the names of those tasks (at most 20).
	UnpublishedTaskNames []string
	StandsNotReady       int
	// Teams are the teams whose stand is not ready (names, at most 20).
	Teams []string
}

// RunStateView is the run state the organizer's page shows.
type RunStateView struct {
	// Now is the clock of the database.
	Now       time.Time
	Event     RunPartView
	Parts     []RunPartView
	Readiness RunReadinessView
	// ReservationConflict: the laboratory has no room for the schedule the event has now (what the sync could not repair);
	// the organizer sees it here, not only in a log.
	ReservationConflict bool
}

// closeRunPart shows a part of an event finished by hand: closed, with no button left.
func closeRunPart(p *RunPartView, at time.Time) {
	p.Phase, p.Press, p.CanCancel = RunClosed, nil, false
	if p.EndAt == nil || at.Before(*p.EndAt) {
		p.EndAt = &at
	}
}

// RunPressInput presses the button of the event (PartID nil) or of one part.
type RunPressInput struct {
	PartID *uuid.UUID
	// KeepEnd keeps the end time; the default keeps the duration.
	KeepEnd bool
	// StartAnyway starts although the machines are not ready; the press is logged.
	StartAnyway bool
}

// RunPartInput names the event (PartID nil) or a part.
type RunPartInput struct{ PartID *uuid.UUID }

// RunExtendInput moves the end of the event or a part later.
type RunExtendInput struct {
	PartID  *uuid.UUID
	Minutes int
}

func phaseOf(w eventModel.RunWindow, now time.Time) RunPhase {
	switch {
	case w.StartMode == eventModel.StartByButton && w.StartedAt == nil:
		return RunWaiting
	case now.Before(w.StartAt):
		if w.StartedAt != nil {
			return RunCountdown
		}
		return RunUpcoming
	case w.EndAt != nil && !now.Before(*w.EndAt):
		return RunClosed
	default:
		return RunOpen
	}
}

func partView(id *uuid.UUID, name string, kind eventModel.StageKind, w eventModel.RunWindow, now time.Time) RunPartView {
	v := RunPartView{PartID: id, Name: name, Kind: kind, StartMode: w.StartMode, Phase: phaseOf(w, now), StartAt: w.StartAt, EndAt: w.EndAt,
		StartedAt: w.StartedAt, PlannedStartAt: w.PlannedStartAt, PlannedEndAt: w.PlannedEndAt, CountdownSeconds: w.CountdownSeconds}
	if w.Pressed() && w.StartedAt.Sub(now) > eventModel.CancelWindow {
		v.CanCancel = true
	}
	if w.StartMode == eventModel.StartByButton && w.StartedAt == nil {
		if res, err := w.PlanPress(now, eventModel.PressOptions{}); err == nil {
			p := &RunPressPreview{T0: res.T0, EndKeepDuration: res.Window.EndAt, Shift: res.Shift}
			if keep, keepErr := w.PlanPress(now, eventModel.PressOptions{KeepEnd: true}); keepErr == nil {
				p.EndKeepEnd = keep.Window.EndAt
			}
			v.Press = p
		}
	}
	return v
}

// GetRunState is the run state of the event: the event, every part, the readiness and the clock of the database.
func (u *EventUseCase) GetRunState(ctx context.Context, eventID uuid.UUID) (RunStateView, error) {
	e, err := u.events.GetByID(ctx, eventID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return RunStateView{}, eventModel.ErrEventNotFound.Err()
		}
		return RunStateView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get event").Err()
	}
	now, err := u.events.DatabaseNow(ctx)
	if err != nil {
		return RunStateView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to read the database clock").Err()
	}
	stages, err := u.stages.List(ctx, eventID)
	if err != nil {
		return RunStateView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to list event stages").Err()
	}
	view := RunStateView{Now: now, Parts: []RunPartView{}}
	// Finished by hand: the event and every part are closed at that moment, whatever their schedule says.
	finishedByHand := e.Lifecycle.ManualFinishAt
	if e.Lifecycle.Configured {
		view.Event = partView(nil, e.Name, eventModel.StageKindTasks, e.Lifecycle.RunWindow(), now)
	}
	for _, s := range stages {
		id := s.ID
		view.Parts = append(view.Parts, partView(&id, s.Name, s.Kind, s.Window(), now))
	}
	if finishedByHand != nil {
		closeRunPart(&view.Event, *finishedByHand)
		for i := range view.Parts {
			closeRunPart(&view.Parts[i], *finishedByHand)
		}
	}
	if view.Readiness, err = u.runReadiness(ctx, eventID, nil, false, false); err != nil {
		return RunStateView{}, err
	}
	if e.Lifecycle.Configured && e.Lifecycle.StartMode == eventModel.StartByButton {
		if fitter, ok := u.resourceGate.(reservationFitter); ok {
			err = fitter.CheckEventReservationFit(ctx, eventID, e.Lifecycle, uuid.Nil)
			view.ReservationConflict = errors.Is(err, calModel.ErrReservationConflict.Err())
		}
	}
	return view, nil
}

// runReadiness reads what the press would open on: the tasks not published and the stands not ready. partID narrows the
// tasks to one part, wholeEvent adds the tasks of no part (they open with the first part, which is the start of the
// event). The moderators' own stand never blocks.
func (u *EventUseCase) runReadiness(ctx context.Context, eventID uuid.UUID, partID *uuid.UUID, onlyOwn, wholeEvent bool) (RunReadinessView, error) {
	r, err := u.GetEventReadiness(ctx, eventID)
	if err != nil {
		return RunReadinessView{}, err
	}
	view := RunReadinessView{Teams: []string{}, UnpublishedTaskNames: []string{}}
	for _, task := range r.UnpublishedTasks {
		switch {
		case !onlyOwn, wholeEvent && task.StageID == nil, partID != nil && task.StageID != nil && *task.StageID == *partID:
			view.UnpublishedTasks++
			if len(view.UnpublishedTaskNames) < 20 {
				view.UnpublishedTaskNames = append(view.UnpublishedTaskNames, task.Name)
			}
		}
	}
	for _, stand := range r.Stands {
		if stand.Moderators {
			continue
		}
		view.StandsNotReady++
		if len(view.Teams) < 20 {
			view.Teams = append(view.Teams, stand.TeamName)
		}
	}
	view.Ready = view.UnpublishedTasks == 0 && view.StandsNotReady == 0
	return view, nil
}

// runMode is what a write of the button does.
type runMode int

const (
	modePress runMode = iota
	modeCancel
	modeExtend
)

// runTarget is the part a press, a cancel or an extension writes, as read for it. asEvent: the call named the event,
// which starts with its first part and ends with its last.
type runTarget struct {
	e       eventModel.Event
	now     time.Time
	part    eventModel.Stage
	index   int
	stages  []eventModel.Stage
	window  eventModel.RunWindow
	asEvent bool
}

// loadRunTarget reads the part a run call is about. Without partID it is the event: the first part, or the last one for
// an extension.
func (u *EventUseCase) loadRunTarget(ctx context.Context, eventID uuid.UUID, partID *uuid.UUID, mode runMode) (runTarget, error) {
	e, err := u.events.GetByID(ctx, eventID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return runTarget{}, eventModel.ErrEventNotFound.Err()
		}
		return runTarget{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get event").Err()
	}
	now, err := u.events.DatabaseNow(ctx)
	if err != nil {
		return runTarget{}, model.ErrPlatform.WithError(err).WithMessage("Failed to read the database clock").Err()
	}
	t := runTarget{e: e, now: now, asEvent: partID == nil}
	if t.stages, err = u.stages.List(ctx, eventID); err != nil {
		return runTarget{}, model.ErrPlatform.WithError(err).WithMessage("Failed to list event stages").Err()
	}
	switch {
	case partID != nil:
		t.index = slices.IndexFunc(t.stages, func(s eventModel.Stage) bool { return s.ID == *partID })
		if t.index < 0 {
			return runTarget{}, eventModel.ErrEventStageNotFound.Err()
		}
	case len(t.stages) == 0:
		return runTarget{}, eventModel.ErrEventRunNotStartable.Err()
	case mode == modeExtend:
		t.index = len(t.stages) - 1
	}
	t.part = t.stages[t.index]
	t.window = t.part.Window()
	return t, nil
}

// retryModified repeats an attempt that lost a race for the row; the next attempt reads again.
func retryModified(attempt func() (RunStateView, error)) (RunStateView, error) {
	var last error
	for range 6 {
		v, err := attempt()
		if errors.Is(err, eventModel.ErrEventModified.Err()) {
			last = err
			continue
		}
		return v, err
	}
	return RunStateView{}, last
}

// PressRun presses the button of the event or of a part. T0 is the database clock plus the countdown; it overwrites the
// start, the plan is kept, and the end keeps the duration (or the end time with KeepEnd). A second press while T0 is
// set changes nothing and returns the same T0. Machines that are not ready refuse the press with the list, unless the
// organizer starts anyway. A longer window the laboratory cannot hold is refused BEFORE anything is written. Once
// written, nothing turns the started run into an error: what follows (the reservation, the lab access) is repeated by
// the background sync.
func (u *EventUseCase) PressRun(ctx context.Context, eventID uuid.UUID, in RunPressInput, by uuid.UUID) (RunStateView, error) {
	if err := requireEventRight(ctx, eventID, rights.EventRun); err != nil {
		return RunStateView{}, err
	}
	return retryModified(func() (RunStateView, error) {
		changed, err := u.pressOnce(ctx, eventID, in, by)
		if err != nil {
			return RunStateView{}, err
		}
		if changed {
			u.afterRunChange(ctx, eventID)
		}
		return u.GetRunState(context.WithoutCancel(ctx), eventID)
	})
}

func (u *EventUseCase) pressOnce(ctx context.Context, eventID uuid.UUID, in RunPressInput, by uuid.UUID) (bool, error) {
	t, err := u.loadRunTarget(ctx, eventID, in.PartID, modePress)
	if err != nil {
		return false, err
	}
	if err = requireStartable(t.e, t.now); err != nil {
		return false, err
	}
	if t.part.Kind == eventModel.StageKindAttackDefense {
		return false, eventModel.ErrEventStageKindUnsupported.Err()
	}
	// A later part starts inside a running event, never before it.
	if t.index > 0 && t.e.Lifecycle.StartMode == eventModel.StartByButton && !t.e.Lifecycle.Pressed() {
		return false, eventModel.ErrEventRunNotStartable.Err()
	}
	if t.window.Pressed() {
		return false, nil // idempotent: the same T0
	}
	readiness, err := u.runReadiness(ctx, eventID, &t.part.ID, true, t.index == 0)
	if err != nil {
		return false, err
	}
	if !readiness.Ready {
		if !in.StartAnyway {
			return false, eventModel.ErrEventRunNotReady.
				WithPublicContext("unpublishedTasks", readiness.UnpublishedTasks).
				WithPublicContext("standsNotReady", readiness.StandsNotReady).
				WithPublicContext("teams", readiness.Teams).Err()
		}
		log.Warn().Str("event_id", eventID.String()).Str("by", by.String()).Int("unpublished_tasks", readiness.UnpublishedTasks).
			Int("stands_not_ready", readiness.StandsNotReady).Msg("Run started although the machines are not ready")
	}
	options := eventModel.PressOptions{KeepEnd: in.KeepEnd}
	if t.index+1 < len(t.stages) {
		options.NotAfter = &t.stages[t.index+1].OpensAt
	}
	result, err := t.window.PlanPress(t.now, options)
	if err != nil {
		return false, err
	}
	return true, u.writeRun(ctx, t, result.Window, by, modePress, runNote{startAnyway: in.StartAnyway && !readiness.Ready, unpublished: readiness.UnpublishedTasks, standsNotReady: readiness.StandsNotReady})
}

// requireStartable refuses a press on an event that is not published, is over or withdrawn.
func requireStartable(e eventModel.Event, now time.Time) error {
	l := e.Lifecycle
	if !l.Published(now) || l.ManualFinishAt != nil || (l.WithdrawAt != nil && !now.Before(*l.WithdrawAt)) {
		return eventModel.ErrEventRunNotStartable.Err()
	}
	return nil
}

// writeRun stores a window of a press, a cancel or an extension. Every write carries its conditions in the statement
// (the row as it was read, the press still open, the cancel not late, the end still ahead), judged by the database; a
// lost race is ErrEventModified (read again), a late cancel or an ended run its own error. A closing the later end of
// the last part would pass moves by the same shift.
func (u *EventUseCase) writeRun(ctx context.Context, t runTarget, w eventModel.RunWindow, by uuid.UUID, mode runMode, note runNote) error {
	next := t.part.WithWindow(w, t.now)
	all := slices.Clone(t.stages)
	all[t.index] = next
	before := t.e.Lifecycle
	lifecycle := before
	if t.index == len(all)-1 && t.part.ClosesAt != nil && next.ClosesAt != nil && lifecycle.WithdrawAt != nil && next.ClosesAt.After(*lifecycle.WithdrawAt) {
		if shift := next.ClosesAt.Sub(*t.part.ClosesAt); shift > 0 {
			moved := lifecycle.WithdrawAt.Add(shift)
			lifecycle.WithdrawAt = &moved
		}
	}
	if err := eventModel.ValidateStages(all, lifecycle.PublishAt, lifecycle.WithdrawAt, t.e.ArchiveAt); err != nil {
		return err
	}
	lifecycle, err := lifecycle.WithParts(all)
	if err != nil {
		return eventModel.ErrEventRunEndBeforeStart.Err()
	}
	// The event's own schedule changes only when its start or end does (or the button of its first part).
	moves := !sameWindow(lifecycle, before) || t.index == 0
	e := t.e
	expected := e.UpdatedAt
	if moves {
		if !e.ArchiveAt.IsZero() && lifecycle.WithdrawAt != nil && lifecycle.WithdrawAt.After(e.ArchiveAt) {
			return eventModel.ErrEventLifecycleInvalid.Err()
		}
		e.UpdateLifecycle(lifecycle, by, t.now)
	}
	if u.uow == nil {
		return model.ErrPlatform.WithMessage("Event transaction is not configured").Err()
	}
	record := func(txCtx context.Context) error { return u.journalEntry(txCtx, runEntry(t, w, by, mode, note)) }
	write := func(txCtx context.Context, repo IRepository) error {
		if u.lifecycleControls {
			if _, err := repo.LockEventForLabSourceChange(txCtx, e.ID); err != nil {
				return err
			}
		}
		partExpected := t.part.UpdatedAt
		_, err := eventStageRepo.New(repo).UpdateGuarded(txCtx, next, eventStageRepo.StageGuard{
			Cancel: mode == modeCancel, ExpectedUpdatedAt: &partExpected, RequireUnpressed: mode == modePress, RequireOpen: mode == modeExtend,
		})
		if err != nil {
			if repositoryTools.IsObjectNotFoundError(err) {
				return errRunNotWritten
			}
			return classifyStageWriteError(err, "update")
		}
		if !moves {
			if u.lifecycleControls {
				if err = u.recomputeRetentionPinsInTransaction(txCtx, repo, e.ID, t.now); err != nil {
					return err
				}
			}
			return record(txCtx)
		}
		affected, err := u.saveLifecycleIn(txCtx, repo, e, expected, t.now, nil, record)
		if err != nil {
			return err
		}
		if affected == 0 {
			return errRunNotWritten
		}
		return nil
	}
	lost := func() error { return u.lostRunRace(ctx, e.ID, t.part.ID, mode) }
	// A start or an extension that moves the window of the reservation is one transaction with it: the calendar lock,
	// the room, the guarded write of the run and the window commit together or not at all. Two events that start at once
	// cannot both take the last room. (A cancel brings the schedule back; the window was only ever widened, so it is left
	// as it is: narrowing it would be a second decision on the calendar for no gain.)
	if runner, ok := u.resourceGate.(reservationRunner); ok && mode != modeCancel && moves {
		handled, runErr := runner.RunWithReservation(ctx, e.ID, lifecycle, by, func(txCtx context.Context, tx any) error {
			repo, isRepo := tx.(IRepository)
			if !isRepo {
				return model.ErrPlatform.WithMessage("The calendar transaction is not the event's").Err()
			}
			// the entry of the log joins this transaction through the context, like the writes
			return write(context.WithValue(txCtx, unitRepoKey{}, repo), repo)
		})
		switch {
		case !handled && runErr == nil:
			// the window needs no change: the run is written alone
		case errors.Is(runErr, errRunNotWritten):
			return lost()
		case errors.Is(runErr, calendarUseCase.ErrCalendarBusy):
			return eventModel.ErrEventRunBusy.Err()
		case errors.Is(runErr, calModel.ErrReservationConflict.Err()):
			return eventModel.ErrEventRunNoCapacity.Err()
		case runErr != nil:
			return runErr
		default:
			return nil
		}
	}
	txCtx, txRepo, unit, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return err
	}
	defer unit.Restore()
	if err = write(txCtx, txRepo); err != nil {
		if errors.Is(err, errRunNotWritten) {
			_ = unit.Restore() // the read below takes a connection of its own
			return lost()
		}
		return err
	}
	if err = unit.Save(); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to save the run of a part").Err()
	}
	return nil
}

// lostRunRace tells why a guarded write wrote nothing: by the clock of the database the part no longer allows it (a
// cancel too late, an end that has passed), or else another write got there first, on the part or on the event's row,
// and the attempt is repeated with a fresh read.
func (u *EventUseCase) lostRunRace(ctx context.Context, eventID, partID uuid.UUID, mode runMode) error {
	fresh, err := u.stages.Get(ctx, eventID, partID)
	if err != nil {
		return eventModel.ErrEventModified.Err()
	}
	now, err := u.events.DatabaseNow(ctx)
	if err != nil {
		return eventModel.ErrEventModified.Err()
	}
	switch {
	case mode == modeCancel && (fresh.StartedAt == nil || fresh.OpensAt.Sub(now) <= time.Second):
		return eventModel.ErrEventRunCancelTooLate.Err()
	case mode == modeExtend && (fresh.ClosesAt == nil || !fresh.ClosesAt.After(now)):
		return eventModel.ErrEventRunEnded.Err()
	}
	// The part still allows it, so another write got there first (the part or the event row): read again.
	return eventModel.ErrEventModified.Err()
}

// errRunNotWritten: the guarded statement of the run wrote no row (a lost race, a late cancel, an end that has passed).
var errRunNotWritten = errors.New("the run was not written")

// afterRunChange follows a run change that is already committed. It never fails the call: the run has started, so an
// error (the laboratory does not answer, the organizer's connection went away) is logged and the background sync repeats
// it (see repairRunReservation). It runs without the cancellation of the request.
func (u *EventUseCase) afterRunChange(ctx context.Context, eventID uuid.UUID) {
	ctx = context.WithoutCancel(ctx)
	u.invalidateLeadPlan(eventID)
	if fitter, ok := u.resourceGate.(reservationFitter); ok {
		if _, err := fitter.FitEventReservation(ctx, eventID, uuid.Nil); err != nil {
			log.Error().Err(err).Str("event_id", eventID.String()).Msg("Run changed, the reservation does not follow yet: the sync repeats it")
		}
	}
	if u.supportsLabAccessPolicy() {
		if err := u.RequestEventLabAccessSyncs(ctx, eventID); err != nil {
			log.Error().Err(err).Str("event_id", eventID.String()).Msg("Run changed, the lab access sync is not requested yet: the sync repeats it")
		}
	}
}

// repairRunReservation is the part of the background sync that brings the reservation window to the schedule of an event
// started by the button, when the call that changed the schedule could not (the laboratory did not answer). A window that
// already fits is left alone.
func (u *EventUseCase) repairRunReservation(ctx context.Context, e eventModel.Event) {
	if !e.Lifecycle.Configured || e.Lifecycle.StartMode != eventModel.StartByButton {
		return
	}
	if fitter, ok := u.resourceGate.(reservationFitter); ok {
		if _, err := fitter.FitEventReservation(ctx, e.ID, uuid.Nil); err != nil {
			log.Warn().Err(err).Str("event_id", e.ID.String()).Msg("The reservation does not follow the run yet")
		}
	}
}

// CancelRun takes a press back (the reservation window is not narrowed: a start only ever widened it, so the wider window
// stays and costs nothing) while more than a second is left before T0 by the clock of the database; the write
// itself checks it under the row lock, so a cancel and T0 cannot both happen.
func (u *EventUseCase) CancelRun(ctx context.Context, eventID uuid.UUID, in RunPartInput, by uuid.UUID) (RunStateView, error) {
	if err := requireEventRight(ctx, eventID, rights.EventRun); err != nil {
		return RunStateView{}, err
	}
	return retryModified(func() (RunStateView, error) {
		t, err := u.loadRunTarget(ctx, eventID, in.PartID, modeCancel)
		if err != nil {
			return RunStateView{}, err
		}
		next, err := t.window.PlanCancel(t.now)
		if err != nil {
			return RunStateView{}, err
		}
		if err = u.writeRun(ctx, t, next, by, modeCancel, runNote{}); err != nil {
			return RunStateView{}, err
		}
		u.afterRunChange(ctx, eventID)
		return u.GetRunState(context.WithoutCancel(ctx), eventID)
	})
}

// ExtendRun moves the end of the event or of a part later by some minutes. A longer window the laboratory cannot hold is
// refused before anything is written; the organizer then keeps the end time or asks for less.
func (u *EventUseCase) ExtendRun(ctx context.Context, eventID uuid.UUID, in RunExtendInput, by uuid.UUID) (RunStateView, error) {
	if err := requireEventRight(ctx, eventID, rights.EventRun); err != nil {
		return RunStateView{}, err
	}
	return retryModified(func() (RunStateView, error) {
		t, err := u.loadRunTarget(ctx, eventID, in.PartID, modeExtend)
		if err != nil {
			return RunStateView{}, err
		}
		if !t.e.Lifecycle.Configured {
			return RunStateView{}, eventModel.ErrEventRunNotStartable.Err()
		}
		if t.e.Lifecycle.ManualFinishAt != nil {
			return RunStateView{}, eventModel.ErrEventRunEnded.Err()
		}
		next, err := t.window.PlanExtend(t.now, in.Minutes)
		if err != nil {
			return RunStateView{}, err
		}
		if err = u.writeRun(ctx, t, next, by, modeExtend, runNote{minutes: in.Minutes}); err != nil {
			return RunStateView{}, err
		}
		u.afterRunChange(ctx, eventID)
		return u.GetRunState(context.WithoutCancel(ctx), eventID)
	})
}

// runNote is what a run entry of the log says besides the schedule: a start although machines were not ready (with how many
// tasks and stands), and how long an extension was.
type runNote struct {
	startAnyway                 bool
	unpublished, standsNotReady int
	minutes                     int
}

// runEntry is the entry of the log of a press, a cancel or an extension of the event (t.part nil) or of a part: the
// moments before and after, no names (a part is named by its id and its label).
func runEntry(t runTarget, w eventModel.RunWindow, by uuid.UUID, mode runMode, note runNote) eventJournalModel.Entry {
	entry := eventJournalModel.Entry{EventID: t.e.ID, ActorID: by, ObjectType: eventJournalModel.ObjectEvent, ObjectID: t.e.ID,
		Before: eventJournalModel.Facts{}, After: eventJournalModel.Facts{}}
	if !t.asEvent {
		entry.ObjectType, entry.ObjectID, entry.ObjectLabel = eventJournalModel.ObjectStage, t.part.ID, t.part.Name
	}
	moment := func(facts eventJournalModel.Facts, name string, at *time.Time) {
		if at != nil {
			facts[name] = timeFact(at)
		}
	}
	end := func(win eventModel.RunWindow) *time.Time { return win.EndAt }
	switch mode {
	case modePress:
		entry.Action = eventJournalModel.ActionRunStarted
		start, finish := t.window.StartAt, end(t.window)
		entry.Before["start_at"] = timeFact(&start)
		moment(entry.Before, "end_at", finish)
		moment(entry.After, "started_at", w.StartedAt)
		moment(entry.After, "start_at", &w.StartAt)
		moment(entry.After, "end_at", end(w))
		entry.After["start_anyway"] = note.startAnyway
		if note.startAnyway {
			entry.After["unpublished_tasks"], entry.After["stands_not_ready"] = note.unpublished, note.standsNotReady
		}
	case modeCancel:
		entry.Action = eventJournalModel.ActionRunCancelled
		moment(entry.Before, "started_at", t.window.StartedAt)
		moment(entry.After, "start_at", &w.StartAt)
	case modeExtend:
		entry.Action = eventJournalModel.ActionRunExtended
		moment(entry.Before, "end_at", end(t.window))
		moment(entry.After, "end_at", end(w))
		entry.After["minutes"] = note.minutes
	}
	return entry
}
