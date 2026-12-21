package event

import (
	"context"
	"errors"
	"slices"
	"time"

	"github.com/gofrs/uuid"
	"github.com/rs/zerolog/log"

	"github.com/cybericebox/backend/internal/delivery/repository/eventStageRepo"
	repositoryTools "github.com/cybericebox/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/backend/internal/model"
	eventModel "github.com/cybericebox/backend/internal/model/event"
	calModel "github.com/cybericebox/backend/internal/model/resourceCalendar"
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
	if e.Lifecycle.Configured {
		view.Event = partView(nil, e.Name, eventModel.StageKindTasks, e.Lifecycle.RunWindow(), now)
	}
	for _, s := range stages {
		id := s.ID
		view.Parts = append(view.Parts, partView(&id, s.Name, s.Kind, s.Window(), now))
	}
	if view.Readiness, err = u.runReadiness(ctx, eventID, nil, false); err != nil {
		return RunStateView{}, err
	}
	return view, nil
}

// runReadiness reads what the press would open on: the tasks not published and the stands not ready. partID narrows the
// tasks to one part; a nil partID with onlyOwn counts the tasks of no part. The moderators' own stand never blocks.
func (u *EventUseCase) runReadiness(ctx context.Context, eventID uuid.UUID, partID *uuid.UUID, onlyOwn bool) (RunReadinessView, error) {
	r, err := u.GetEventReadiness(ctx, eventID)
	if err != nil {
		return RunReadinessView{}, err
	}
	view := RunReadinessView{Teams: []string{}, UnpublishedTaskNames: []string{}}
	for _, task := range r.UnpublishedTasks {
		switch {
		case !onlyOwn, partID == nil && task.StageID == nil, partID != nil && task.StageID != nil && *task.StageID == *partID:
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

// runGuard is what the statement of a write of the button demands of the database clock.
type runGuard int

const (
	guardNone runGuard = iota
	// guardCancel: more than a second is left before T0.
	guardCancel
	// guardExtend: the end is still ahead.
	guardExtend
)

// runMode is what a write of the button does.
type runMode int

const (
	modePress runMode = iota
	modeCancel
	modeExtend
)

func (m runMode) guard() runGuard {
	switch m {
	case modeCancel:
		return guardCancel
	case modeExtend:
		return guardExtend
	}
	return guardNone
}

// target is the event (part nil) or one part, as read for a press, a cancel or an extension.
type runTarget struct {
	e      eventModel.Event
	now    time.Time
	part   *eventModel.Stage
	stages []eventModel.Stage
	window eventModel.RunWindow
}

func (u *EventUseCase) loadRunTarget(ctx context.Context, eventID uuid.UUID, partID *uuid.UUID) (runTarget, error) {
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
	t := runTarget{e: e, now: now, window: e.Lifecycle.RunWindow()}
	if partID == nil {
		return t, nil
	}
	if t.stages, err = u.stages.List(ctx, eventID); err != nil {
		return runTarget{}, model.ErrPlatform.WithError(err).WithMessage("Failed to list event stages").Err()
	}
	index := slices.IndexFunc(t.stages, func(s eventModel.Stage) bool { return s.ID == *partID })
	if index < 0 {
		return runTarget{}, eventModel.ErrEventStageNotFound.Err()
	}
	t.part = &t.stages[index]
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
	t, err := u.loadRunTarget(ctx, eventID, in.PartID)
	if err != nil {
		return false, err
	}
	if err = requireStartable(t.e, t.now); err != nil {
		return false, err
	}
	if t.part != nil {
		if t.part.Kind == eventModel.StageKindAttackDefense {
			return false, eventModel.ErrEventStageKindUnsupported.Err()
		}
		// A part starts inside a running event, never before it.
		if t.e.Lifecycle.StartMode == eventModel.StartByButton && !t.e.Lifecycle.Pressed() {
			return false, eventModel.ErrEventRunNotStartable.Err()
		}
	}
	if t.window.Pressed() {
		return false, nil // idempotent: the same T0
	}
	readiness, err := u.runReadiness(ctx, eventID, in.PartID, true)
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
	result, err := t.window.PlanPress(t.now, eventModel.PressOptions{KeepEnd: in.KeepEnd})
	if err != nil {
		return false, err
	}
	return true, u.writeRun(ctx, t, result.Window, by, modePress)
}

// requireStartable refuses a press on an event that is not published, is over or withdrawn.
func requireStartable(e eventModel.Event, now time.Time) error {
	l := e.Lifecycle
	if !l.Configured || now.Before(l.PublishAt) || l.ManualFinishAt != nil || (l.WithdrawAt != nil && !now.Before(*l.WithdrawAt)) {
		return eventModel.ErrEventRunNotStartable.Err()
	}
	return nil
}

// writeRun stores a window of a press, a cancel or an extension, for the event or for a part. Every write carries its
// conditions in the statement (the row as it was read, the press still open, the cancel not late, the end still ahead),
// judged by the database; a lost race is ErrEventModified (read again), a late cancel or an ended run its own error.
func (u *EventUseCase) writeRun(ctx context.Context, t runTarget, w eventModel.RunWindow, by uuid.UUID, mode runMode) error {
	if t.part == nil {
		return u.writeEventRun(ctx, t, w, by, mode)
	}
	next := t.part.WithWindow(w, t.now)
	all := slices.Clone(t.stages)
	for i := range all {
		if all[i].ID == next.ID {
			all[i] = next
		}
	}
	if err := eventModel.ValidateStages(all, t.e.Lifecycle.StartAt, t.e.Lifecycle.FinishAt, t.e.ArchiveAt); err != nil {
		return err
	}
	if u.uow == nil {
		return model.ErrPlatform.WithMessage("Event transaction is not configured").Err()
	}
	txCtx, txRepo, unit, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return err
	}
	defer unit.Restore()
	if u.lifecycleControls {
		if _, err = txRepo.LockEventForLabSourceChange(txCtx, t.e.ID); err != nil {
			return err
		}
	}
	expected := t.part.UpdatedAt
	_, err = eventStageRepo.New(txRepo).UpdateGuarded(txCtx, next, eventStageRepo.StageGuard{
		Cancel: mode == modeCancel, ExpectedUpdatedAt: &expected, RequireUnpressed: mode == modePress, RequireOpen: mode == modeExtend,
	})
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return u.lostRunRace(ctx, t.e.ID, &t.part.ID, expected, mode)
		}
		return classifyStageWriteError(err, "update")
	}
	if u.lifecycleControls {
		if err = u.recomputeRetentionPinsInTransaction(txCtx, txRepo, t.e.ID, t.now); err != nil {
			return err
		}
	}
	if err = unit.Save(); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to save the run of a part").Err()
	}
	return nil
}

// lostRunRace tells why a guarded write wrote nothing: the row changed since it was read (read again), or the row is
// as it was and the clock of the database said no (a cancel too late, an end that has passed).
func (u *EventUseCase) lostRunRace(ctx context.Context, eventID uuid.UUID, partID *uuid.UUID, expected time.Time, mode runMode) error {
	var current time.Time
	if partID == nil {
		fresh, err := u.events.GetByID(ctx, eventID)
		if err != nil {
			return eventModel.ErrEventModified.Err()
		}
		current = fresh.UpdatedAt
	} else {
		fresh, err := u.stages.Get(ctx, eventID, *partID)
		if err != nil {
			return eventModel.ErrEventModified.Err()
		}
		current = fresh.UpdatedAt
	}
	if current.Equal(expected) {
		switch mode {
		case modeCancel:
			return eventModel.ErrEventRunCancelTooLate.Err()
		case modeExtend:
			return eventModel.ErrEventRunEnded.Err()
		}
	}
	return eventModel.ErrEventModified.Err()
}

func (u *EventUseCase) writeEventRun(ctx context.Context, t runTarget, w eventModel.RunWindow, by uuid.UUID, mode runMode) error {
	e := t.e
	expected := e.UpdatedAt
	lifecycle, err := e.Lifecycle.WithRunWindow(w)
	if err != nil {
		return err
	}
	if !e.ArchiveAt.IsZero() && (!lifecycle.StartAt.Before(e.ArchiveAt) ||
		(lifecycle.FinishAt != nil && lifecycle.FinishAt.After(e.ArchiveAt)) ||
		(lifecycle.WithdrawAt != nil && lifecycle.WithdrawAt.After(e.ArchiveAt))) {
		return eventModel.ErrEventLifecycleInvalid.Err()
	}
	if mode != modeCancel {
		// Room for the new window is settled BEFORE anything is written, so nobody sees a countdown that is taken away.
		if err = u.requireReservationRoom(ctx, e.ID, lifecycle, by); err != nil {
			return err
		}
	}
	e.UpdateLifecycle(lifecycle, by, t.now)
	affected, err := u.saveLifecycleWithStages(ctx, e, expected, t.now, mode.guard(), func(context.Context) error { return nil })
	if err != nil {
		return err
	}
	if affected == 0 {
		return u.lostRunRace(ctx, e.ID, nil, expected, mode)
	}
	return nil
}

// requireReservationRoom refuses a schedule the laboratory cannot hold; nothing is saved by the check.
func (u *EventUseCase) requireReservationRoom(ctx context.Context, eventID uuid.UUID, lifecycle eventModel.Lifecycle, by uuid.UUID) error {
	fitter, ok := u.resourceGate.(reservationFitter)
	if !ok {
		return nil
	}
	if err := fitter.CheckEventReservationFit(ctx, eventID, lifecycle, by); err != nil {
		if errors.Is(err, calModel.ErrReservationConflict.Err()) {
			return eventModel.ErrEventRunNoCapacity.Err()
		}
		return err
	}
	return nil
}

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

// CancelRun takes a press back while more than a second is left before T0 by the clock of the database; the write
// itself checks it under the row lock, so a cancel and T0 cannot both happen.
func (u *EventUseCase) CancelRun(ctx context.Context, eventID uuid.UUID, in RunPartInput, by uuid.UUID) (RunStateView, error) {
	return retryModified(func() (RunStateView, error) {
		t, err := u.loadRunTarget(ctx, eventID, in.PartID)
		if err != nil {
			return RunStateView{}, err
		}
		next, err := t.window.PlanCancel(t.now)
		if err != nil {
			return RunStateView{}, err
		}
		if err = u.writeRun(ctx, t, next, by, modeCancel); err != nil {
			return RunStateView{}, err
		}
		u.afterRunChange(ctx, eventID)
		return u.GetRunState(context.WithoutCancel(ctx), eventID)
	})
}

// ExtendRun moves the end of the event or of a part later by some minutes. A longer window the laboratory cannot hold is
// refused before anything is written; the organizer then keeps the end time or asks for less.
func (u *EventUseCase) ExtendRun(ctx context.Context, eventID uuid.UUID, in RunExtendInput, by uuid.UUID) (RunStateView, error) {
	return retryModified(func() (RunStateView, error) {
		t, err := u.loadRunTarget(ctx, eventID, in.PartID)
		if err != nil {
			return RunStateView{}, err
		}
		if !t.e.Lifecycle.Configured {
			return RunStateView{}, eventModel.ErrEventRunNotStartable.Err()
		}
		next, err := t.window.PlanExtend(t.now, in.Minutes)
		if err != nil {
			return RunStateView{}, err
		}
		if err = u.writeRun(ctx, t, next, by, modeExtend); err != nil {
			return RunStateView{}, err
		}
		u.afterRunChange(ctx, eventID)
		return u.GetRunState(context.WithoutCancel(ctx), eventID)
	})
}
