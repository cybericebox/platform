package event

import (
	"context"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventExerciseRepo"
	"github.com/cybericebox/platform/backend/internal/model"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventExerciseModel "github.com/cybericebox/platform/backend/internal/model/eventExercise"
	eventJournalModel "github.com/cybericebox/platform/backend/internal/model/eventJournal"
)

// SetEventExerciseOrder places every active big task of the event in the given order, in one change with one journal
// entry. The ids must be exactly the attached ones: a set that differs (a task was added or removed meanwhile) or another
// version in If-Match is the event-modified conflict, and nothing is written. It returns the new version.
func (u *EventUseCase) SetEventExerciseOrder(ctx context.Context, eventID uuid.UUID, ids []uuid.UUID) (time.Time, error) {
	if u.uow == nil {
		return time.Time{}, model.ErrPlatform.WithMessage("Event transaction is not configured").Err()
	}
	txCtx, txRepo, unit, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return time.Time{}, err
	}
	defer unit.Restore()
	sets := eventExerciseRepo.New(txRepo)
	if err = sets.LockEvent(txCtx, eventID); err != nil {
		return time.Time{}, model.ErrPlatform.WithError(err).WithMessage("Failed to lock the event exercises").Err()
	}
	all, err := sets.List(txCtx, eventID)
	if err != nil {
		return time.Time{}, model.ErrPlatform.WithError(err).WithMessage("Failed to list event exercises").Err()
	}
	current := eventExerciseModel.OrderedActive(all)
	if err = eventModel.CheckExpectedVersion(txCtx, eventExerciseModel.OrderVersion(current)); err != nil {
		return time.Time{}, err
	}
	attached := make(map[uuid.UUID]bool, len(current))
	for _, id := range current {
		attached[id] = true
	}
	if len(ids) != len(current) {
		return time.Time{}, eventModel.ErrEventModified.Err()
	}
	for _, id := range ids {
		// Taken once: a repeated id would leave another one without a place.
		if !attached[id] {
			return time.Time{}, eventModel.ErrEventModified.Err()
		}
		delete(attached, id)
	}
	for place, id := range ids {
		rows, setErr := sets.SetSortOrder(txCtx, eventID, id, int32(place))
		if setErr != nil {
			return time.Time{}, model.ErrPlatform.WithError(setErr).WithMessage("Failed to set the order of the big tasks").Err()
		}
		if rows == 0 {
			return time.Time{}, eventModel.ErrEventModified.Err()
		}
	}
	if err = u.journalEntry(txCtx, eventJournalModel.Entry{EventID: eventID, Action: eventJournalModel.ActionTaskOrderUpdated,
		ObjectType: eventJournalModel.ObjectEvent, ObjectID: eventID,
		Before: orderFacts(current), After: orderFacts(ids)}); err != nil {
		return time.Time{}, err
	}
	if err = unit.Save(); err != nil {
		return time.Time{}, model.ErrPlatform.WithError(err).WithMessage("Failed to save the order of the big tasks").Err()
	}
	return eventExerciseModel.OrderVersion(ids), nil
}

// orderFacts is an order in the journal: how many big tasks, and the first of them (a fact holds at most 50 values).
func orderFacts(ids []uuid.UUID) eventJournalModel.Facts {
	return eventJournalModel.Facts{"count": len(ids), "task_id": factIDs(ids)}
}

func factIDs(ids []uuid.UUID) []string {
	out := make([]string, 0, min(len(ids), 50))
	for _, id := range ids[:min(len(ids), 50)] {
		out = append(out, id.String())
	}
	return out
}
