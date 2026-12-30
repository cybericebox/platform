package event

import (
	"context"
	"errors"
	"github.com/cybericebox/platform/backend/internal/authz/rights"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventRepo"
	repositoryTools "github.com/cybericebox/platform/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/platform/backend/internal/model"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventJournalModel "github.com/cybericebox/platform/backend/internal/model/eventJournal"
)

// FinishRun finishes a running event now: ManualFinishAt is the clock of the database, and every reader goes by the
// effective finish. It waits for the answers in flight (they count) and holds back the new ones, which are then judged
// against the finish. An event already finished by hand is left as it is, so a second press or two organizers at once
// give one finish and one entry of the log. There is no way back: an extension is refused after it.
func (u *EventUseCase) FinishRun(ctx context.Context, eventID uuid.UUID, by uuid.UUID) (RunStateView, error) {
	if err := requireEventRight(ctx, eventID, rights.EventRun); err != nil {
		return RunStateView{}, err
	}
	var err error
	for range 6 {
		var changed bool
		if changed, err = u.finishOnce(ctx, eventID, by); errors.Is(err, errRunNotWritten) {
			continue // the row changed between the read and the write: read it again
		}
		if err != nil {
			return RunStateView{}, err
		}
		if changed {
			u.afterRunChange(ctx, eventID)
			u.wakeLabLifecycle(context.WithoutCancel(ctx))
		}
		return u.GetRunState(context.WithoutCancel(ctx), eventID)
	}
	return RunStateView{}, eventModel.ErrEventModified.Err()
}

func (u *EventUseCase) finishOnce(ctx context.Context, eventID, by uuid.UUID) (bool, error) {
	if u.uow == nil {
		return false, model.ErrPlatform.WithMessage("Event transaction is not configured").Err()
	}
	txCtx, txRepo, unit, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return false, err
	}
	defer unit.Restore()
	events := eventRepo.New(txRepo)
	if err = events.LockFinish(txCtx, eventID); err != nil {
		return false, model.ErrPlatform.WithError(err).WithMessage("Failed to lock the finish of the event").Err()
	}
	e, err := events.GetByID(txCtx, eventID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return false, eventModel.ErrEventNotFound.Err()
		}
		return false, model.ErrPlatform.WithError(err).WithMessage("Failed to get event").Err()
	}
	if e.Lifecycle.ManualFinishAt != nil {
		return false, nil
	}
	// Read after the lock: no answer that was let in before has a later moment.
	now, err := events.DatabaseNow(txCtx)
	if err != nil {
		return false, model.ErrPlatform.WithError(err).WithMessage("Failed to read the database clock").Err()
	}
	lifecycle, err := e.Lifecycle.FinishNow(now)
	if err != nil {
		return false, err
	}
	if err = eventModel.CheckExpectedVersion(ctx, e.UpdatedAt); err != nil {
		return false, err
	}
	before, expected := e.Lifecycle, e.UpdatedAt
	e.UpdateLifecycle(lifecycle, by, now)
	record := func(txCtx context.Context) error {
		b, a := lifecycleFacts(before, e.Lifecycle)
		return u.journalEntry(context.WithValue(txCtx, unitRepoKey{}, txRepo), eventJournalModel.Entry{EventID: eventID, ActorID: by,
			Action: eventJournalModel.ActionRunFinished, ObjectType: eventJournalModel.ObjectEvent, ObjectID: eventID, Before: b, After: a})
	}
	affected, err := u.saveLifecycleIn(txCtx, txRepo, e, expected, now, nil, record)
	if err != nil {
		return false, err
	}
	if affected == 0 {
		return false, errRunNotWritten
	}
	if err = unit.Save(); err != nil {
		return false, model.ErrPlatform.WithError(err).WithMessage("Failed to finish the event").Err()
	}
	return true, nil
}
