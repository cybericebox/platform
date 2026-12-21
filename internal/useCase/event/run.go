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

// PressRun presses the button of the event or of a part. T0 is the database clock plus the countdown; it overwrites the
// start, the plan is kept, and the end keeps the duration (or the end time with KeepEnd). A second press while T0 is
// set changes nothing and returns the same T0. Machines that are not ready refuse the press with the list, unless the
// organizer starts anyway.
func (u *EventUseCase) PressRun(ctx context.Context, eventID uuid.UUID, in RunPressInput, by uuid.UUID) (RunStateView, error) {
	var lastErr error
	for range 3 {
		undo, err := u.pressOnce(ctx, eventID, in, by)
		if errors.Is(err, eventModel.ErrEventModified.Err()) {
			lastErr = err
			continue
		}
		if err != nil {
			return RunStateView{}, err
		}
		if undo != nil {
			if err = u.afterRunChange(ctx, eventID); err != nil {
				if errors.Is(err, eventModel.ErrEventRunNoCapacity.Err()) {
					_ = undo(ctx)
					u.invalidateLeadPlan(eventID)
				}
				return RunStateView{}, err
			}
		}
		return u.GetRunState(ctx, eventID)
	}
	return RunStateView{}, lastErr
}

// pressOnce presses once. The undo it returns puts the schedule back (nil: nothing changed).
func (u *EventUseCase) pressOnce(ctx context.Context, eventID uuid.UUID, in RunPressInput, by uuid.UUID) (func(context.Context) error, error) {
	e, err := u.events.GetByID(ctx, eventID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return nil, eventModel.ErrEventNotFound.Err()
		}
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to get event").Err()
	}
	now, err := u.events.DatabaseNow(ctx)
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to read the database clock").Err()
	}
	if err = requireStartable(e, now); err != nil {
		return nil, err
	}
	window := e.Lifecycle.RunWindow()
	var part *eventModel.Stage
	var stages []eventModel.Stage
	if in.PartID != nil {
		if stages, err = u.stages.List(ctx, eventID); err != nil {
			return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to list event stages").Err()
		}
		index := slices.IndexFunc(stages, func(s eventModel.Stage) bool { return s.ID == *in.PartID })
		if index < 0 {
			return nil, eventModel.ErrEventStageNotFound.Err()
		}
		part = &stages[index]
		if part.Kind == eventModel.StageKindAttackDefense {
			return nil, eventModel.ErrEventStageKindUnsupported.Err()
		}
		window = part.Window()
		// A part starts inside a running event, never before it.
		if e.Lifecycle.StartMode == eventModel.StartByButton && !e.Lifecycle.Pressed() {
			return nil, eventModel.ErrEventRunNotStartable.Err()
		}
	}
	if window.Pressed() {
		return nil, nil // idempotent: the same T0
	}
	readiness, err := u.runReadiness(ctx, eventID, in.PartID, true)
	if err != nil {
		return nil, err
	}
	if !readiness.Ready {
		if !in.StartAnyway {
			return nil, eventModel.ErrEventRunNotReady.
				WithPublicContext("unpublishedTasks", readiness.UnpublishedTasks).
				WithPublicContext("standsNotReady", readiness.StandsNotReady).
				WithPublicContext("teams", readiness.Teams).Err()
		}
		log.Warn().Str("event_id", eventID.String()).Str("by", by.String()).Int("unpublished_tasks", readiness.UnpublishedTasks).
			Int("stands_not_ready", readiness.StandsNotReady).Msg("Run started although the machines are not ready")
	}
	result, err := window.PlanPress(now, eventModel.PressOptions{KeepEnd: in.KeepEnd})
	if err != nil {
		return nil, err
	}
	if err = u.writeRun(ctx, e, part, stages, result.Window, now, by, false); err != nil {
		return nil, err
	}
	return u.revertRun(e, part, by), nil
}

// revertRun puts the event (part nil) or the part back as it was before a change.
func (u *EventUseCase) revertRun(old eventModel.Event, part *eventModel.Stage, by uuid.UUID) func(context.Context) error {
	return func(ctx context.Context) error {
		now, err := u.events.DatabaseNow(ctx)
		if err != nil {
			return err
		}
		now = now.Add(time.Microsecond)
		if part != nil {
			back := *part
			back.UpdatedAt = now
			_, err = u.stages.Update(ctx, back)
			return err
		}
		fresh, err := u.events.GetByID(ctx, old.ID)
		if err != nil {
			return err
		}
		expected := fresh.UpdatedAt
		fresh.UpdateLifecycle(old.Lifecycle, by, now)
		affected, err := u.saveLifecycleWithStages(ctx, fresh, expected, now, false)
		if err == nil && affected == 0 {
			err = eventModel.ErrEventModified.Err()
		}
		return err
	}
}

// requireStartable refuses a press on an event that is not published, is over or withdrawn.
func requireStartable(e eventModel.Event, now time.Time) error {
	l := e.Lifecycle
	if !l.Configured || now.Before(l.PublishAt) || l.ManualFinishAt != nil || (l.WithdrawAt != nil && !now.Before(*l.WithdrawAt)) {
		return eventModel.ErrEventRunNotStartable.Err()
	}
	return nil
}

// writeRun stores a window of a press, a cancel or an extension, for the event (part nil) or for a part.
func (u *EventUseCase) writeRun(ctx context.Context, e eventModel.Event, part *eventModel.Stage, stages []eventModel.Stage, w eventModel.RunWindow, now time.Time, by uuid.UUID, cancel bool) error {
	if part == nil {
		return u.writeEventRun(ctx, e, w, now, by, cancel)
	}
	next := part.WithWindow(w, now)
	all := slices.Clone(stages)
	for i := range all {
		if all[i].ID == next.ID {
			all[i] = next
		}
	}
	if err := eventModel.ValidateStages(all, e.Lifecycle.StartAt, e.Lifecycle.FinishAt, e.ArchiveAt); err != nil {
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
		if _, err = txRepo.LockEventForLabSourceChange(txCtx, e.ID); err != nil {
			return err
		}
	}
	repo := eventStageRepo.New(txRepo)
	if cancel {
		_, err = repo.UpdateCancel(txCtx, next)
	} else {
		_, err = repo.Update(txCtx, next)
	}
	if err != nil {
		if cancel && repositoryTools.IsObjectNotFoundError(err) {
			return eventModel.ErrEventRunCancelTooLate.Err()
		}
		return classifyStageWriteError(err, "update")
	}
	if u.lifecycleControls {
		if err = u.recomputeRetentionPinsInTransaction(txCtx, txRepo, e.ID, now); err != nil {
			return err
		}
	}
	if err = unit.Save(); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to save the run of a part").Err()
	}
	return nil
}

func (u *EventUseCase) writeEventRun(ctx context.Context, e eventModel.Event, w eventModel.RunWindow, now time.Time, by uuid.UUID, cancel bool) error {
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
	e.UpdateLifecycle(lifecycle, by, now)
	affected, err := u.saveLifecycleWithStages(ctx, e, expected, now, cancel)
	if err != nil {
		return err
	}
	if affected == 0 {
		if cancel {
			// Either the clock of the database is within a second of T0 or the row changed: tell which.
			if fresh, getErr := u.events.GetByID(ctx, e.ID); getErr == nil && fresh.UpdatedAt.Equal(expected) {
				return eventModel.ErrEventRunCancelTooLate.Err()
			}
		}
		return eventModel.ErrEventModified.Err()
	}
	return nil
}

// afterRunChange follows a run change: the reservation window fits the new schedule (refused, with the change taken
// back, when the laboratory has no room), the lead plan is dropped and the lab access sync wakes up.
func (u *EventUseCase) afterRunChange(ctx context.Context, eventID uuid.UUID) error {
	u.invalidateLeadPlan(eventID)
	if fitter, ok := u.resourceGate.(reservationFitter); ok {
		if _, err := fitter.FitEventReservation(ctx, eventID, uuid.Nil); err != nil {
			if errors.Is(err, calModel.ErrReservationConflict.Err()) {
				return eventModel.ErrEventRunNoCapacity.Err()
			}
			return err
		}
	}
	if u.supportsLabAccessPolicy() {
		return u.RequestEventLabAccessSyncs(ctx, eventID)
	}
	return nil
}

// CancelRun takes a press back while more than a second is left before T0 by the clock of the database; the write
// itself checks it under the row lock, so a cancel and T0 cannot both happen.
func (u *EventUseCase) CancelRun(ctx context.Context, eventID uuid.UUID, in RunPartInput, by uuid.UUID) (RunStateView, error) {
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
	window := e.Lifecycle.RunWindow()
	var part *eventModel.Stage
	var stages []eventModel.Stage
	if in.PartID != nil {
		if stages, err = u.stages.List(ctx, eventID); err != nil {
			return RunStateView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to list event stages").Err()
		}
		index := slices.IndexFunc(stages, func(s eventModel.Stage) bool { return s.ID == *in.PartID })
		if index < 0 {
			return RunStateView{}, eventModel.ErrEventStageNotFound.Err()
		}
		part = &stages[index]
		window = part.Window()
	}
	next, err := window.PlanCancel(now)
	if err != nil {
		return RunStateView{}, err
	}
	if err = u.writeRun(ctx, e, part, stages, next, now, by, true); err != nil {
		return RunStateView{}, err
	}
	if err = u.afterRunChange(ctx, eventID); err != nil {
		return RunStateView{}, err
	}
	return u.GetRunState(ctx, eventID)
}

// ExtendRun moves the end of the event or a part later by some minutes. A longer window that the laboratory cannot hold
// is refused and the extension taken back; the organizer then keeps the end time or asks for less.
func (u *EventUseCase) ExtendRun(ctx context.Context, eventID uuid.UUID, in RunExtendInput, by uuid.UUID) (RunStateView, error) {
	for range 3 {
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
		if !e.Lifecycle.Configured {
			return RunStateView{}, eventModel.ErrEventRunNotStartable.Err()
		}
		window := e.Lifecycle.RunWindow()
		var part *eventModel.Stage
		var stages []eventModel.Stage
		if in.PartID != nil {
			if stages, err = u.stages.List(ctx, eventID); err != nil {
				return RunStateView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to list event stages").Err()
			}
			index := slices.IndexFunc(stages, func(s eventModel.Stage) bool { return s.ID == *in.PartID })
			if index < 0 {
				return RunStateView{}, eventModel.ErrEventStageNotFound.Err()
			}
			part = &stages[index]
			window = part.Window()
		}
		next, err := window.PlanExtend(now, in.Minutes)
		if err != nil {
			return RunStateView{}, err
		}
		if err = u.writeRun(ctx, e, part, stages, next, now, by, false); err != nil {
			if errors.Is(err, eventModel.ErrEventModified.Err()) {
				continue
			}
			return RunStateView{}, err
		}
		if err = u.afterRunChange(ctx, eventID); err != nil {
			// No room for the longer window: put the old end back, then refuse.
			if errors.Is(err, eventModel.ErrEventRunNoCapacity.Err()) {
				_ = u.revertRun(e, part, by)(ctx)
				u.invalidateLeadPlan(eventID)
			}
			return RunStateView{}, err
		}
		return u.GetRunState(ctx, eventID)
	}
	return RunStateView{}, eventModel.ErrEventModified.Err()
}
