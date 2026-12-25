package event

import (
	"context"
	"github.com/gofrs/uuid"

	repositoryTools "github.com/cybericebox/platform/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/platform/backend/internal/model"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventExerciseModel "github.com/cybericebox/platform/backend/internal/model/eventExercise"
	eventJournalModel "github.com/cybericebox/platform/backend/internal/model/eventJournal"
)

// OpenEventExercise presses the button of a big task: its teams may see it from this moment, by the clock of the
// database. It is done once (a second press answers with the same moment and writes nothing), works only for a big task
// that opens by the button, and only while the event and the part of the task run. It cannot be taken back: nobody loses
// an access once given. The machines of the task are prepared by the stand pass as for any other task; the rule of task
// access lets the teams in from this moment.
func (u *EventUseCase) OpenEventExercise(ctx context.Context, eventID, eventExerciseID, by uuid.UUID) (EventExerciseView, error) {
	var view EventExerciseView
	err := u.inUnit(ctx, func(ctx context.Context, tx *EventUseCase) error {
		sets := tx.eventExercises
		if lockErr := sets.LockEvent(ctx, eventID); lockErr != nil {
			return model.ErrPlatform.WithError(lockErr).WithMessage("Failed to lock the event exercises").Err()
		}
		set, getErr := sets.GetByID(ctx, eventID, eventExerciseID)
		if getErr != nil {
			if repositoryTools.IsObjectNotFoundError(getErr) {
				return eventExerciseModel.ErrEventExerciseNotFound.Err()
			}
			return model.ErrPlatform.WithError(getErr).WithMessage("Failed to get event exercise").Err()
		}
		if pressErr := set.CanPress(); pressErr != nil {
			return pressErr
		}
		if set.OpenedAt != nil {
			view = toEventExerciseView(set)
			return nil
		}
		if runErr := tx.requireRunningPart(ctx, eventID, set); runErr != nil {
			return runErr
		}
		opened, first, openErr := sets.Open(ctx, eventID, eventExerciseID)
		if openErr != nil {
			if repositoryTools.IsObjectNotFoundError(openErr) {
				return eventExerciseModel.ErrEventExerciseNotFound.Err()
			}
			return model.ErrPlatform.WithError(openErr).WithMessage("Failed to open the big task").Err()
		}
		view = toEventExerciseView(opened)
		if !first {
			return nil
		}
		return tx.journalEntry(ctx, eventJournalModel.Entry{EventID: eventID, ActorID: by, Action: eventJournalModel.ActionTaskOpened,
			ObjectType: eventJournalModel.ObjectTask, ObjectID: eventExerciseID,
			After: eventJournalModel.Facts{"opened_at": *opened.OpenedAt}})
	})
	return view, err
}

// requireRunningPart: the event is running and the part of the big task is open now.
func (u *EventUseCase) requireRunningPart(ctx context.Context, eventID uuid.UUID, set eventExerciseModel.EventExercise) error {
	event, err := u.events.GetByID(ctx, eventID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return eventModel.ErrEventNotFound.Err()
		}
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get event").Err()
	}
	now := u.dbNow(ctx).UTC()
	if event.Lifecycle.Status(now) != eventModel.LifecycleStarted {
		return eventExerciseModel.ErrEventExerciseNotRunning.Err()
	}
	if set.StageID == nil {
		return nil
	}
	stage, err := u.stages.Get(ctx, eventID, *set.StageID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return nil
		}
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get the part").Err()
	}
	if !eventModel.StagePhaseAt(&stage, now).Rated() {
		return eventExerciseModel.ErrEventExerciseNotRunning.Err()
	}
	return nil
}
