package event

import (
	"context"
	"encoding/json"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventCorrectionRepo"
	repositoryTools "github.com/cybericebox/platform/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/platform/backend/internal/model"
	eventChallengeModel "github.com/cybericebox/platform/backend/internal/model/eventChallenge"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
)

// QuestionChoiceVariant is one variant of a choice or a matching question, as an organizer sees it to accept another
// answer: the items, what the key holds right and the sets accepted since.
type QuestionChoiceVariant struct {
	Variant int32
	// Teams hold this variant.
	Teams                int64
	Options, Left, Right []exerciseModel.AnswerItem
	// Key is what is right by the key; Accepted are the sets standing corrections added.
	Key      eventChallengeModel.Choice
	Accepted []eventChallengeModel.Choice
}

// QuestionChoices are the variants of a choice or a matching question.
type QuestionChoices struct {
	Type     exerciseModel.AnswerType
	Variants []QuestionChoiceVariant
}

// ListQuestionChoices reads the items and the right answers of a choice or a matching question. It is for organizers
// who may read answers; a participant never gets any of it.
func (u *EventUseCase) ListQuestionChoices(ctx context.Context, eventID, challengeID uuid.UUID) (QuestionChoices, error) {
	corrections := eventCorrectionRepo.New(u.repo)
	challenge, err := corrections.Read(ctx, eventID, challengeID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return QuestionChoices{}, eventChallengeModel.ErrEventChallengeNotFound.Err()
		}
		return QuestionChoices{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get the question").Err()
	}
	answer := eventChallengeModel.AnswerOfSnapshot(challenge.Snapshot)
	if !eventChallengeModel.IsChoice(answer.Type) {
		return QuestionChoices{}, eventChallengeModel.ErrCorrectionNotApplicable.Err()
	}
	variants, err := corrections.Variants(ctx, challengeID)
	if err != nil {
		return QuestionChoices{}, model.ErrPlatform.WithError(err).WithMessage("Failed to read the variants of the question").Err()
	}
	standing, err := corrections.StandingAnswers(ctx, challengeID)
	if err != nil {
		return QuestionChoices{}, model.ErrPlatform.WithError(err).WithMessage("Failed to read the accepted answers").Err()
	}
	out := QuestionChoices{Type: answer.Type, Variants: make([]QuestionChoiceVariant, 0, len(variants))}
	for _, v := range variants {
		items := eventChallengeModel.AnswerOfSnapshot(v.Snapshot)
		view := QuestionChoiceVariant{Variant: v.Index, Teams: v.Teams, Options: items.Options, Left: items.Left, Right: items.Right}
		if len(v.AnswerKey) > 0 {
			var key eventChallengeModel.AnswerKey
			if err = json.Unmarshal(v.AnswerKey, &key); err != nil {
				return QuestionChoices{}, model.ErrPlatform.WithError(err).WithMessage("Failed to read the answer key").Err()
			}
			view.Key.Options = key.Correct
			// The pairs are listed in the order of the left column.
			for _, item := range items.Left {
				if right, ok := key.Pairs[item.ID]; ok {
					view.Key.Matches = append(view.Key.Matches, eventChallengeModel.Match{Left: item.ID, Right: right})
				}
			}
		}
		for _, s := range standing {
			if set, ok := eventChallengeModel.ParseAcceptedChoice(s.Value); ok && set.Variant == v.Index {
				view.Accepted = append(view.Accepted, set.Choice)
			}
		}
		out.Variants = append(out.Variants, view)
	}
	return out, nil
}
