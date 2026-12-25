package eventAnalytics

import (
	"context"
	"encoding/json"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventAnalyticsRepo"
	"github.com/cybericebox/platform/backend/internal/model"
	eventChallengeModel "github.com/cybericebox/platform/backend/internal/model/eventChallenge"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
)

type (
	// ChoiceOptionView is an option and the number of teams that chose it in any attempt.
	ChoiceOptionView struct {
		ID      uuid.UUID
		Text    string
		Teams   int64
		Correct bool
	}

	// ChoicePairView is a pair of a matching table and the number of teams that made it in any attempt.
	ChoicePairView struct {
		LeftID, RightID     uuid.UUID
		LeftText, RightText string
		Teams               int64
		Correct             bool
	}

	// ChoiceVariantView is one variant of the question. Teams answered it at least once in the period.
	ChoiceVariantView struct {
		Variant int32
		Teams   int64
		Options []ChoiceOptionView
		Pairs   []ChoicePairView
	}

	// TaskChoicesView is what the teams chose; Type is empty and Variants empty for a question answered by typing.
	TaskChoicesView struct {
		Type     exerciseModel.AnswerType
		Variants []ChoiceVariantView
		Period   PeriodView
	}
)

// GetEventAnalyticsTaskChoices counts the teams per option or pair of a choice or a matching question. It says which
// items are right, so it is restricted like the wrong answer texts (the caller enforces the sensitive access).
func (u *EventAnalyticsUseCase) GetEventAnalyticsTaskChoices(ctx context.Context, eventID, challengeID uuid.UUID, from, to *time.Time) (TaskChoicesView, error) {
	_, _, period, err := u.reportPeriod(ctx, eventID, from, to)
	if err != nil {
		return TaskChoicesView{}, err
	}
	key := "choices:" + eventID.String() + ":" + challengeID.String() + ":" + periodKey(period)
	return cachedReportOf(ctx, u.cache, key, func(ctx context.Context) (TaskChoicesView, error) {
		if _, err := u.taskOf(ctx, eventID, challengeID); err != nil {
			return TaskChoicesView{}, err
		}
		variants, err := u.store.TaskVariants(ctx, challengeID)
		if err != nil {
			return TaskChoicesView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to read the variants of the question").Err()
		}
		answers, err := u.store.TaskChoices(ctx, eventID, challengeID, period)
		if err != nil {
			return TaskChoicesView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to read the choices").Err()
		}
		accepted, err := u.store.TaskAcceptedAnswers(ctx, challengeID)
		if err != nil {
			return TaskChoicesView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to read the accepted answers").Err()
		}
		view, err := countChoices(variants, answers, accepted)
		if err != nil {
			return TaskChoicesView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to read the answer key").Err()
		}
		view.Period = periodView(period)
		return view, nil
	})
}

// countChoices counts each team once per option or pair, whatever the number of its attempts that hold it. An option
// or a pair is right when the key holds it or a set a correction accepted for the variant does.
func countChoices(variants []eventAnalyticsRepo.TaskVariant, answers []eventAnalyticsRepo.ChoiceAnswer, accepted []string) (TaskChoicesView, error) {
	out := TaskChoicesView{Variants: []ChoiceVariantView{}}
	for _, v := range variants {
		items := eventChallengeModel.AnswerOfSnapshot(v.Snapshot)
		if !eventChallengeModel.IsChoice(items.Type) {
			continue
		}
		out.Type = items.Type
		var key eventChallengeModel.AnswerKey
		if len(v.AnswerKey) > 0 {
			if err := json.Unmarshal(v.AnswerKey, &key); err != nil {
				return TaskChoicesView{}, err
			}
		}
		rightOptions := map[uuid.UUID]bool{}
		rightPairs := map[eventChallengeModel.Match]bool{}
		for _, id := range key.Correct {
			rightOptions[id] = true
		}
		for left, right := range key.Pairs {
			rightPairs[eventChallengeModel.Match{Left: left, Right: right}] = true
		}
		for _, value := range accepted {
			set, ok := eventChallengeModel.ParseAcceptedChoice(value)
			if !ok || set.Variant != v.Index {
				continue
			}
			for _, id := range set.Options {
				rightOptions[id] = true
			}
			for _, match := range set.Matches {
				rightPairs[match] = true
			}
		}
		teams := map[uuid.UUID]bool{}
		options := map[uuid.UUID]map[uuid.UUID]bool{}
		pairs := map[eventChallengeModel.Match]map[uuid.UUID]bool{}
		for _, a := range answers {
			var choice eventChallengeModel.Choice
			if a.Variant != v.Index || json.Unmarshal([]byte(a.Answer), &choice) != nil {
				continue
			}
			teams[a.TeamID] = true
			for _, id := range choice.Options {
				if options[id] == nil {
					options[id] = map[uuid.UUID]bool{}
				}
				options[id][a.TeamID] = true
			}
			for _, match := range choice.Matches {
				if pairs[match] == nil {
					pairs[match] = map[uuid.UUID]bool{}
				}
				pairs[match][a.TeamID] = true
			}
		}
		view := ChoiceVariantView{Variant: v.Index, Teams: int64(len(teams)), Options: []ChoiceOptionView{}, Pairs: []ChoicePairView{}}
		for _, option := range items.Options {
			view.Options = append(view.Options, ChoiceOptionView{ID: option.ID, Text: option.Text, Teams: int64(len(options[option.ID])),
				Correct: rightOptions[option.ID]})
		}
		// Every right pair is listed, chosen or not, and every other pair somebody made.
		for _, left := range items.Left {
			for _, right := range items.Right {
				match := eventChallengeModel.Match{Left: left.ID, Right: right.ID}
				correct := rightPairs[match]
				if !correct && len(pairs[match]) == 0 {
					continue
				}
				view.Pairs = append(view.Pairs, ChoicePairView{LeftID: left.ID, RightID: right.ID, LeftText: left.Text, RightText: right.Text,
					Teams: int64(len(pairs[match])), Correct: correct})
			}
		}
		out.Variants = append(out.Variants, view)
	}
	return out, nil
}
