package event

import (
	"context"
	"math"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventConfigModel "github.com/cybericebox/platform/backend/internal/model/eventConfig"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
)

// previewAward is what the demonstration holds for this solve. The demonstration is a world of its own: nothing the
// real teams of the event did counts in it, so its team is always the first to solve a task. It takes the whole value
// of the task (time decay still runs over the window of the event), the bonus of the first solve and pays for its hints
// as the event charges them.
func (u *EventUseCase) previewAward(ctx context.Context, event uuid.UUID, rules previewRules, task exerciseModel.Task, solvedAt time.Time, penalty int32) (awarded, bonus int32, first bool, err error) {
	// A task not answered by a flag takes no place and gives nothing.
	if !previewScores(task) {
		return 0, 0, false, nil
	}
	challenge, connected := rules.tasks[task.ID]
	if !connected {
		return max(rules.points(task)-penalty, 0), 0, true, nil
	}
	e, err := u.events.GetByID(ctx, event)
	if err != nil {
		return 0, 0, false, previewFailure(err)
	}
	profile := eventModel.TaskScoringProfile(e.ScoringProfile, challenge.ScoringOverride, e.ForceEventScoring, true)
	value := challenge.Points
	if profile.Mode == eventModel.ScoringTimeDecay {
		window, err := u.repo.GetPreviewDecayWindow(ctx, postgres.GetPreviewDecayWindowParams{EventID: event, EventChallengeID: challenge.ID})
		if err != nil {
			return 0, 0, false, previewFailure(err)
		}
		value = profile.AwardTime(challenge.Points, solvedAt.Sub(window.DecayFrom), window.DecayTo.Sub(window.DecayFrom))
	}
	early := func(mode eventModel.ScoringMode) bool {
		return mode == eventModel.ScoringStatic || mode == eventModel.ScoringPopularityCurve
	}
	if early(e.ScoringProfile.Mode) && early(profile.Mode) {
		bonus = int32(math.Round(float64(challenge.Points) * float64(e.FirstSolveBonus[0]) / 100))
	}
	if rules.config.HintChargeMode == eventConfigModel.HintChargeBalance {
		return value + bonus - penalty, bonus, true, nil
	}
	return max(value-penalty, 0) + bonus, bonus, true, nil
}
