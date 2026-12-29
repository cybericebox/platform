package event

import (
	"context"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventExerciseRepo"
	repositoryTools "github.com/cybericebox/platform/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/platform/backend/internal/model"
	eventExerciseModel "github.com/cybericebox/platform/backend/internal/model/eventExercise"
	eventJournalModel "github.com/cybericebox/platform/backend/internal/model/eventJournal"
)

// SetEventExercisePlacementInput is the new place of a big task: the whole of it, as the organizer sees it.
type SetEventExercisePlacementInput struct {
	SortOrder int32
	OpenMode  eventExerciseModel.OpenMode
	OpenAt    *time.Time
	CloseAt   *time.Time
	// OpenAfterSeconds and CloseAfterSeconds are the relative times of the setting.
	OpenAfterSeconds  *int32
	CloseAfterSeconds *int32
	// ShownBeforeOpen and KeptAfterClose: see eventExerciseModel.Showing; left out they stay.
	ShownBeforeOpen *bool
	KeptAfterClose  eventExerciseModel.OptionalBool
	// After lists the big tasks this one comes after (it opens for a team once the team finished all of them); nil or
	// empty: none.
	After []uuid.UUID
}

// SetEventExercisePlacement sets the order, the way of opening, the closing time and the big tasks an active attachment comes
// after. The tasks it comes after must be active attachments of the same event and must not (even through other tasks)
// come after it: the graph is checked under a lock on the attachments of the event, so two organizers cannot close a
// cycle together. Nothing here opens or closes a task by itself yet; the data is what the start of a part will read.
func (u *EventUseCase) SetEventExercisePlacement(ctx context.Context, eventID, eventExerciseID uuid.UUID, in SetEventExercisePlacementInput) (EventExerciseView, error) {
	if u.uow == nil {
		return EventExerciseView{}, model.ErrPlatform.WithMessage("Event transaction is not configured").Err()
	}
	placement := eventExerciseModel.Placement{SortOrder: in.SortOrder, Showing: eventExerciseModel.Showing{OpenMode: in.OpenMode, OpenAt: in.OpenAt,
		OpenAfterSeconds: in.OpenAfterSeconds, CloseAt: in.CloseAt, CloseAfterSeconds: in.CloseAfterSeconds,
		ShownBeforeOpen: in.ShownBeforeOpen, KeptAfterClose: in.KeptAfterClose}, After: in.After}
	if err := placement.Validate(eventExerciseID); err != nil {
		return EventExerciseView{}, err
	}
	txCtx, txRepo, unit, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return EventExerciseView{}, err
	}
	defer unit.Restore()
	sets := eventExerciseRepo.New(txRepo)
	if err = sets.LockEvent(txCtx, eventID); err != nil {
		return EventExerciseView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to lock the event exercises").Err()
	}
	link, err := sets.GetByID(txCtx, eventID, eventExerciseID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return EventExerciseView{}, eventExerciseModel.ErrEventExerciseNotFound.Err()
		}
		return EventExerciseView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get event exercise").Err()
	}
	if err = link.EnsureActive(); err != nil {
		return EventExerciseView{}, err
	}
	edges, edgesErr := sets.After(txCtx, eventID)
	if edgesErr != nil {
		return EventExerciseView{}, model.ErrPlatform.WithError(edgesErr).WithMessage("Failed to read the order of the big tasks").Err()
	}
	if len(placement.After) > 0 {
		all, listErr := sets.List(txCtx, eventID)
		if listErr != nil {
			return EventExerciseView{}, model.ErrPlatform.WithError(listErr).WithMessage("Failed to list event exercises").Err()
		}
		active := make(map[uuid.UUID]bool, len(all))
		for _, other := range all {
			if other.Status == eventExerciseModel.StatusActive {
				active[other.ID] = true
			}
		}
		for _, other := range placement.After {
			if !active[other] {
				return EventExerciseView{}, eventExerciseModel.ErrEventExerciseAfterInvalid.Err()
			}
		}
		if eventExerciseModel.AfterCycle(edges, eventExerciseID, placement.After) {
			return EventExerciseView{}, eventExerciseModel.ErrEventExerciseAfterCycle.Err()
		}
		world, worldErr := u.loadAfterWorld(txCtx, txRepo, eventID)
		if worldErr != nil {
			return EventExerciseView{}, worldErr
		}
		world.edges = map[uuid.UUID][]uuid.UUID{eventExerciseID: placement.After}
		if err = world.check(nil); err != nil {
			return EventExerciseView{}, err
		}
	}
	updated, err := sets.SetPlacement(txCtx, eventID, eventExerciseID, placement)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return EventExerciseView{}, eventExerciseModel.ErrEventExerciseNotActive.Err()
		}
		return EventExerciseView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to set the place of the big task").Err()
	}
	if err = sets.ReplaceAfter(txCtx, eventID, eventExerciseID, placement.After); err != nil {
		return EventExerciseView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to set the big tasks it comes after").Err()
	}
	if err = u.journalEntry(txCtx, eventJournalModel.Entry{EventID: eventID, Action: eventJournalModel.ActionPlacementUpdated,
		ObjectType: eventJournalModel.ObjectTask, ObjectID: eventExerciseID,
		Before: placementFacts(link.SortOrder, int(link.OpenMode), link.OpenAt, link.CloseAt, len(edges[eventExerciseID])),
		After:  placementFacts(placement.SortOrder, int(placement.OpenMode), placement.OpenAt, placement.CloseAt, len(placement.After))}); err != nil {
		return EventExerciseView{}, err
	}
	if err = unit.Save(); err != nil {
		return EventExerciseView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to save the place of the big task").Err()
	}
	view := toEventExerciseView(updated)
	view.After = append([]uuid.UUID{}, placement.After...)
	return view, nil
}

// placementFacts is the short form of the place of a big task for the journal.
func placementFacts(order int32, mode int, openAt, closeAt *time.Time, after ...int) eventJournalModel.Facts {
	f := eventJournalModel.Facts{"sort_order": int(order), "open_mode": mode, "open_at": timeFact(openAt), "close_at": timeFact(closeAt)}
	if len(after) > 0 {
		f["after_count"] = after[0]
	}
	return f
}
