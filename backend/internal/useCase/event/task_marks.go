package event

import (
	"context"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventTaskMarkRepo"
	"github.com/cybericebox/platform/backend/internal/model"
	eventChallengeModel "github.com/cybericebox/platform/backend/internal/model/eventChallenge"
	eventJournalModel "github.com/cybericebox/platform/backend/internal/model/eventJournal"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
)

// The "this task is wrong" mark: a note of an organiser on a task of their event. It changes no content, answer, attempt
// or score; it is kept with the module, its version and the task, also after the event is gone.

// ListWrongTaskMarks lists the marks the tasks of the event carry now.
func (u *EventUseCase) ListWrongTaskMarks(ctx context.Context, eventID uuid.UUID) ([]eventChallengeModel.WrongMark, error) {
	marks, err := eventTaskMarkRepo.New(u.repo).Standing(ctx, eventID)
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to list task marks").Err()
	}
	return marks, nil
}

// MarkTaskWrong marks a task, or replaces the comment of its mark.
func (u *EventUseCase) MarkTaskWrong(ctx context.Context, eventID, eventExerciseID, challengeID uuid.UUID, comment string) (eventChallengeModel.WrongMark, error) {
	text, err := eventChallengeModel.WrongMarkComment(comment)
	if err != nil {
		return eventChallengeModel.WrongMark{}, err
	}
	now := time.Now().UTC()
	if err = u.inUnit(ctx, func(txCtx context.Context, tx *EventUseCase) error {
		affected, setErr := eventTaskMarkRepo.New(tx.repo).Set(txCtx, eventID, eventExerciseID, challengeID, text, actorID(txCtx), now)
		if setErr != nil {
			return model.ErrPlatform.WithError(setErr).WithMessage("Failed to mark the task").Err()
		}
		if affected == 0 {
			return eventChallengeModel.ErrEventChallengeNotFound.Err()
		}
		return tx.journalEntry(txCtx, eventJournalModel.Entry{EventID: eventID, Action: eventJournalModel.ActionChallengeMarkedWrong,
			ObjectType: eventJournalModel.ObjectChallenge, ObjectID: challengeID})
	}); err != nil {
		return eventChallengeModel.WrongMark{}, err
	}
	return eventChallengeModel.WrongMark{ChallengeID: challengeID, Comment: text, MarkedAt: now}, nil
}

// UnmarkTaskWrong takes the mark off. A task without one is left as it is.
func (u *EventUseCase) UnmarkTaskWrong(ctx context.Context, eventID, challengeID uuid.UUID) error {
	return u.inUnit(ctx, func(txCtx context.Context, tx *EventUseCase) error {
		affected, err := eventTaskMarkRepo.New(tx.repo).Clear(txCtx, eventID, challengeID, actorID(txCtx), time.Now().UTC())
		if err != nil {
			return model.ErrPlatform.WithError(err).WithMessage("Failed to take the mark off").Err()
		}
		if affected == 0 {
			return nil
		}
		return tx.journalEntry(txCtx, eventJournalModel.Entry{EventID: eventID, Action: eventJournalModel.ActionChallengeUnmarked,
			ObjectType: eventJournalModel.ObjectChallenge, ObjectID: challengeID})
	})
}

func actorID(ctx context.Context) uuid.UUID {
	if claims, ok := rbac.CurrentUserSessionFromContext(ctx); ok {
		return claims.UserID
	}
	return uuid.Nil
}
