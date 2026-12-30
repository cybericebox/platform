package event

import (
	"context"
	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventStageRepo"
	repositoryTools "github.com/cybericebox/platform/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/platform/backend/internal/model"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventConfigModel "github.com/cybericebox/platform/backend/internal/model/eventConfig"
	eventJournalModel "github.com/cybericebox/platform/backend/internal/model/eventJournal"
)

// GetEventLifecycle returns the canonical runtime state for an event manager.
func (u *EventUseCase) GetEventLifecycle(ctx context.Context, id uuid.UUID) (EventLifecycleView, error) {
	e, err := u.events.GetByID(ctx, id)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return EventLifecycleView{}, eventModel.ErrEventNotFound.Err()
		}
		return EventLifecycleView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get event").Err()
	}
	plan, err := u.eventInfrastructurePlan(ctx, id)
	if err != nil {
		return EventLifecycleView{}, err
	}
	view := toEventLifecycleView(e, time.Now(), plan)
	if e.Lifecycle.PublishHeld {
		if view.PublishMissing, err = u.publicationMissing(ctx, e); err != nil {
			return EventLifecycleView{}, err
		}
	}
	return view, nil
}

// UpdateEventLifecycle changes an event's runtime model. Authorization belongs
// to the event-scoped delivery gate; this use case preserves optimistic locking
// so two managers cannot silently overwrite each other's schedule.
func (u *EventUseCase) UpdateEventLifecycle(ctx context.Context, id uuid.UUID, in UpdateLifecycleInput, updatedBy uuid.UUID) (EventLifecycleView, error) {
	e, err := u.events.GetByID(ctx, id)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return EventLifecycleView{}, eventModel.ErrEventNotFound.Err()
		}
		return EventLifecycleView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get event").Err()
	}
	if err = eventModel.CheckExpectedVersion(ctx, e.UpdatedAt); err != nil {
		return EventLifecycleView{}, err
	}
	if err = requireEventRight(ctx, id, rights.EventSettingsEdit); err != nil {
		return EventLifecycleView{}, err
	}
	now := time.Now()
	stages, err := u.stages.List(ctx, id)
	if err != nil {
		return EventLifecycleView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to list event stages").Err()
	}
	// The first save of the schedule brings the first part with it; afterwards the parts are edited on their own.
	var first *eventModel.Stage
	switch {
	case len(stages) == 0 && in.FirstPart == nil:
		return EventLifecycleView{}, eventModel.ErrEventLifecycleInvalid.Err()
	case len(stages) > 0 && in.FirstPart != nil:
		return EventLifecycleView{}, eventModel.ErrEventLifecycleInvalid.Err()
	case in.FirstPart != nil:
		part, partErr := newFirstPart(id, *in.FirstPart, now)
		if partErr != nil {
			return EventLifecycleView{}, partErr
		}
		first, stages = &part, []eventModel.Stage{part}
		// A named part is more than the start and the end: naming parts goes with the tasks.
		if part.Name != "" {
			if err = requireEventRight(ctx, id, rights.EventTasksEdit); err != nil {
				return EventLifecycleView{}, err
			}
		}
	}
	// The start and the end are the parts'. A finish already recorded by a manager is kept.
	lifecycle := eventModel.Lifecycle{Configured: true, JoinPolicy: in.JoinPolicy, PublishAt: in.PublishAt, WithdrawAt: in.WithdrawAt,
		ManualFinishAt: e.Lifecycle.ManualFinishAt, ReadyBy: e.Lifecycle.ReadyBy}
	if in.ReadyBy.Set {
		lifecycle.ReadyBy = in.ReadyBy.Value
	}
	if err = eventModel.ValidateStages(stages, lifecycle.PublishAt, lifecycle.WithdrawAt, e.ArchiveAt); err != nil {
		return EventLifecycleView{}, err
	}
	if lifecycle, err = lifecycle.WithParts(stages); err != nil {
		return EventLifecycleView{}, err
	}
	if err = e.ScoringProfile.ValidateParts(stages); err != nil {
		return EventLifecycleView{}, err
	}
	if lifecycle.PublishAt.Before(e.AvailableFrom) ||
		(!e.ArchiveAt.IsZero() && (!lifecycle.StartAt.Before(e.ArchiveAt) ||
			(lifecycle.FinishAt != nil && lifecycle.FinishAt.After(e.ArchiveAt)) ||
			(lifecycle.WithdrawAt != nil && lifecycle.WithdrawAt.After(e.ArchiveAt)))) {
		return EventLifecycleView{}, eventModel.ErrEventLifecycleInvalid.Err()
	}
	expected := e.UpdatedAt
	// Once publication has happened, moving PublishAt into the future would
	// make the participation format appear editable again and hide an already
	// published event. Keep the original publication instant immutable.
	if e.Lifecycle.Published(now) && !lifecycle.PublishAt.Equal(e.Lifecycle.PublishAt) {
		return EventLifecycleView{}, eventModel.ErrEventLifecycleInvalid.Err()
	}
	config, err := u.configs.Get(ctx, id)
	if err != nil && !repositoryTools.IsObjectNotFoundError(err) {
		return EventLifecycleView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get event config").Err()
	}
	if config.Participation == nil {
		return EventLifecycleView{}, eventConfigModel.ErrParticipationRequired.Err()
	}
	// A future schedule may be stored while the agent is healthy; runtime paths
	// re-check later. But an update that opens runtime now must fail before the
	// lifecycle row or access-sync state is written.
	if lifecycle.RuntimeOpen(now) {
		if _, err = u.requireEventLaboratories(ctx, id); err != nil {
			return EventLifecycleView{}, err
		}
	}
	before := e.Lifecycle
	e.UpdateLifecycle(lifecycle, updatedBy, now)
	record := func(txCtx context.Context) error {
		// Saving the schedule is the organiser's word on a copied one.
		if before.PublishUnchecked {
			if err := u.inUnit(txCtx, func(ctx context.Context, tx *EventUseCase) error {
				return tx.events.ConfirmCopiedSchedule(ctx, id)
			}); err != nil {
				return model.ErrPlatform.WithError(err).WithMessage("Failed to record the check of a copied schedule").Err()
			}
		}
		// Time decay runs from the start to the planned finish: moving them moves points already earned.
		if !before.StartAt.Equal(e.Lifecycle.StartAt) || !sameInstantPointer(before.FinishAt, e.Lifecycle.FinishAt) {
			if err := u.inUnit(txCtx, func(ctx context.Context, tx *EventUseCase) error {
				return tx.announceScoreboardReload(ctx, id, now)
			}); err != nil {
				return err
			}
		}
		b, a := lifecycleFacts(before, e.Lifecycle)
		if len(a) == 0 {
			return nil
		}
		return u.journalEntry(txCtx, eventJournalModel.Entry{EventID: id, ActorID: updatedBy, Action: eventJournalModel.ActionLifecycleUpdated,
			ObjectType: eventJournalModel.ObjectEvent, ObjectID: id, Before: b, After: a})
	}
	affected, err := u.saveLifecycleWithStages(ctx, e, expected, now, first, record)
	if err != nil {
		return EventLifecycleView{}, err
	}
	if affected == 0 {
		if _, err = u.events.GetByID(ctx, id); err != nil {
			return EventLifecycleView{}, eventModel.ErrEventNotFound.Err()
		}
		return EventLifecycleView{}, eventModel.ErrEventModified.Err()
	}
	u.invalidateLeadPlan(id)
	// A withdrawal earlier than the end of the reservation ends the reservation there too: the labs are deleted at the
	// end of the reservation window and at no other time.
	shortenedTo, runningLabs, err := u.shortenReservationToWithdrawal(ctx, id, lifecycle.WithdrawAt, updatedBy)
	if err != nil {
		return EventLifecycleView{}, err
	}
	if u.supportsLabAccessPolicy() {
		if err = u.RequestEventLabAccessSyncs(ctx, id); err != nil {
			return EventLifecycleView{}, err
		}
	}
	plan, err := u.eventInfrastructurePlan(ctx, id)
	if err != nil {
		return EventLifecycleView{}, err
	}
	looked := u.gateAfterSchedule(ctx, id, before, lifecycle.PublishAt)
	view := toEventLifecycleView(e, now, plan)
	if looked {
		if after, getErr := u.events.GetByID(ctx, id); getErr == nil && after.Lifecycle.PublishHeld {
			view.PublishHeld, view.Status = true, eventModel.LifecycleNotPublished
			if view.PublishMissing, err = u.publicationMissing(ctx, after); err != nil {
				return EventLifecycleView{}, err
			}
		}
	}
	view.ReservationShortenedTo, view.RunningLabs = shortenedTo, runningLabs
	return view, nil
}

// newFirstPart builds the first part of an event from the first save of its schedule.
func newFirstPart(eventID uuid.UUID, in FirstPartInput, now time.Time) (eventModel.Stage, error) {
	part, err := eventModel.NewStage(eventID, in.Name, in.OpensAt, in.ClosesAt, now)
	if err != nil {
		return eventModel.Stage{}, err
	}
	countdown := eventModel.DefaultCountdownSeconds
	if in.CountdownSeconds != nil {
		countdown = *in.CountdownSeconds
	}
	if err = part.SetRun(eventModel.StageKindTasks, in.StartMode, countdown); err != nil {
		return eventModel.Stage{}, err
	}
	return part, nil
}

// saveLifecycleWithStages writes the event schedule in one transaction with what depends on it; first is the first part
// of an event that has none yet.
func (u *EventUseCase) saveLifecycleWithStages(ctx context.Context, e eventModel.Event, expected, now time.Time, first *eventModel.Stage, record func(context.Context) error) (int64, error) {
	stages, err := u.stages.List(ctx, e.ID)
	if err != nil {
		return 0, model.ErrPlatform.WithError(err).WithMessage("Failed to list event stages").Err()
	}
	if len(stages) == 0 && first == nil && !u.lifecycleControls {
		var affected int64
		err = u.inUnit(ctx, func(txCtx context.Context, tx *EventUseCase) error {
			var updateErr error
			if affected, updateErr = tx.events.UpdateLifecycle(txCtx, e, expected); updateErr != nil {
				return model.ErrPlatform.WithError(updateErr).WithMessage("Failed to update event lifecycle").Err()
			}
			if affected == 0 {
				return nil
			}
			return record(txCtx)
		})
		return affected, err
	}
	if u.uow == nil {
		return 0, model.ErrPlatform.WithMessage("Event transaction is not configured").Err()
	}
	txCtx, txRepo, unit, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return 0, err
	}
	defer unit.Restore()
	affected, err := u.saveLifecycleIn(txCtx, txRepo, e, expected, now, first, record)
	if err != nil || affected == 0 {
		return 0, err
	}
	if err = unit.Save(); err != nil {
		return 0, model.ErrPlatform.WithError(err).WithMessage("Failed to update event lifecycle").Err()
	}
	return affected, nil
}

// saveLifecycleIn is the write of the schedule on a transaction the caller owns: the first part when there is none, the
// lifecycle row and the retention that depends on it. The start and the end of e must be those of the parts as they
// are now; a part changed since they were computed is ErrEventModified. The caller commits.
func (u *EventUseCase) saveLifecycleIn(txCtx context.Context, txRepo IRepository, e eventModel.Event, expected, now time.Time, first *eventModel.Stage, record func(context.Context) error) (int64, error) {
	if u.lifecycleControls {
		if _, err := txRepo.LockEventForLabSourceChange(txCtx, e.ID); err != nil {
			return 0, err
		}
	}
	stageRepo := eventStageRepo.New(txRepo)
	if first != nil {
		if _, err := stageRepo.Create(txCtx, *first); err != nil {
			return 0, classifyStageWriteError(err, "create")
		}
	}
	stages, err := stageRepo.List(txCtx, e.ID)
	if err != nil {
		return 0, err
	}
	derived, err := e.Lifecycle.WithParts(stages)
	if err != nil {
		return 0, err
	}
	if !sameWindow(derived, e.Lifecycle) {
		return 0, eventModel.ErrEventModified.Err()
	}

	affected, err := u.eventsIn(txRepo).UpdateLifecycle(txCtx, e, expected)
	if err != nil {
		return 0, model.ErrPlatform.WithError(err).WithMessage("Failed to update event lifecycle").Err()
	}
	if affected == 0 {
		return 0, nil
	}
	if u.lifecycleControls {
		if err = u.refreshWholeEventRetentionInTransaction(txCtx, txRepo, e, now); err != nil {
			return 0, err
		}
		if err = u.recomputeRetentionPinsInTransaction(txCtx, txRepo, e.ID, now); err != nil {
			return 0, err
		}
	}
	if err = record(txCtx); err != nil {
		return 0, err
	}
	return affected, nil
}

// sameWindow says two lifecycles start and end at the same moments.
func sameWindow(a, b eventModel.Lifecycle) bool {
	return a.StartAt.Equal(b.StartAt) && sameInstantPointer(a.FinishAt, b.FinishAt)
}

// syncScheduleWithParts writes the start and the end of the event after its parts changed, on the transaction of that
// change: the organizer who changed a part is the one who moved the schedule.
// needed is the right a moved start or end asks for; empty when the caller has been asked already.
func (u *EventUseCase) syncScheduleWithParts(txCtx context.Context, txRepo IRepository, e eventModel.Event, now time.Time, needed rights.Right) error {
	stages, err := eventStageRepo.New(txRepo).List(txCtx, e.ID)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to list event stages").Err()
	}
	if err = e.ScoringProfile.ValidateParts(stages); err != nil {
		return err
	}
	if err = checkTaskDecayHasEnd(txCtx, txRepo, e, stages); err != nil {
		return err
	}
	next, err := e.Lifecycle.WithParts(stages)
	if err != nil {
		return err
	}
	if sameWindow(next, e.Lifecycle) && next.StartMode == e.Lifecycle.StartMode && next.CountdownSeconds == e.Lifecycle.CountdownSeconds {
		return nil
	}
	if needed != "" {
		if err = requireEventRight(txCtx, e.ID, needed); err != nil {
			return err
		}
	}
	actor := e.UpdatedBy.UUID
	if claims, ok := rbac.CurrentUserSessionFromContext(txCtx); ok {
		actor = claims.UserID
	}
	expected := e.UpdatedAt
	e.UpdateLifecycle(next, actor, now)
	affected, err := u.eventsIn(txRepo).UpdateLifecycle(txCtx, e, expected)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to update event lifecycle").Err()
	}
	if affected == 0 {
		return eventModel.ErrEventModified.Err()
	}
	if u.lifecycleControls {
		if err = u.refreshWholeEventRetentionInTransaction(txCtx, txRepo, e, now); err != nil {
			return err
		}
	}
	return nil
}

func (u *EventUseCase) eventsIn(repo IRepository) *eventRepo.Repository { return eventRepo.New(repo) }

// ScheduleChangeView is one recorded change of the event schedule: who, when, and the schedule before and after.
type ScheduleChangeView struct {
	ID        uuid.UUID
	ChangedAt time.Time
	// ChangedBy / ChangedByName: the manager the application stamped as the editor. ByApplication false means the
	// row changed outside the application (a hand edit); DBRole then says which database role did it.
	ChangedBy     *uuid.UUID
	ChangedByName string
	ByApplication bool
	DBRole        string
	Before, After ScheduleView
}

// ScheduleView is the schedule columns of an event at one moment.
type ScheduleView struct {
	JoinPolicy       int16
	PublishAt        time.Time
	StartAt          time.Time
	FinishAt         *time.Time
	WithdrawAt       *time.Time
	ManualFinishedAt *time.Time
}

// ListEventScheduleChanges returns the latest recorded schedule changes of the event, newest first.
func (u *EventUseCase) ListEventScheduleChanges(
	ctx context.Context,
	eventID uuid.UUID,
) ([]ScheduleChangeView, error) {
	if _, err := u.events.GetByID(ctx, eventID); err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return nil, eventModel.ErrEventNotFound.Err()
		}
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to get event").Err()
	}
	changes, err := u.events.ScheduleChanges(ctx, eventID)
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).
			WithMessage("Failed to list schedule changes").
			Err()
	}
	out := make([]ScheduleChangeView, 0, len(changes))
	for _, c := range changes {
		out = append(out, ScheduleChangeView{
			ID:            c.ID,
			ChangedAt:     c.ChangedAt,
			ChangedBy:     c.ChangedBy,
			ChangedByName: c.ChangedByName,
			ByApplication: c.ByApplication,
			DBRole:        c.DBRole,
			Before: ScheduleView{
				JoinPolicy:       c.OldJoinPolicy,
				PublishAt:        c.OldPublishAt,
				StartAt:          c.OldStartAt,
				FinishAt:         c.OldFinishAt,
				WithdrawAt:       c.OldWithdrawAt,
				ManualFinishedAt: c.OldManualFinish,
			},
			After: ScheduleView{
				JoinPolicy:       c.NewJoinPolicy,
				PublishAt:        c.NewPublishAt,
				StartAt:          c.NewStartAt,
				FinishAt:         c.NewFinishAt,
				WithdrawAt:       c.NewWithdrawAt,
				ManualFinishedAt: c.NewManualFinish,
			},
		})
	}
	return out, nil
}

// sameInstantPointer reports the same moment, or none in both.
func sameInstantPointer(a, b *time.Time) bool {
	if a == nil || b == nil {
		return a == nil && b == nil
	}
	return a.Equal(*b)
}
