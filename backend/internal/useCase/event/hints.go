package event

import (
	"context"
	"slices"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventConfigRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventCorrectionRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/teamChallengeRepo"
	repositoryTools "github.com/cybericebox/platform/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/platform/backend/internal/model"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventChallengeModel "github.com/cybericebox/platform/backend/internal/model/eventChallenge"
	eventConfigModel "github.com/cybericebox/platform/backend/internal/model/eventConfig"
	participantModel "github.com/cybericebox/platform/backend/internal/model/participant"
	teamChallengeModel "github.com/cybericebox/platform/backend/internal/model/teamChallenge"
)

// UnlockHint opens one hint of a board challenge for the caller's whole
// team. Idempotent per team: a repeat returns the first unlock. The cost is
// fixed at unlock time — the effective event cost, or 0 once the team solved
// the challenge or the event finished. In balance mode a paid unlock changes
// the scoreboard at once.
//
// seenCost is the price the person was shown (nil: not sent). When the price of a hint the team has not opened yet
// is another one, nothing is taken: the answer is the locked hint with the price it has now.
func (u *EventUseCase) UnlockHint(ctx context.Context, eventID, userID, challengeID, hintID uuid.UUID, seenCost *int32) (OwnHintView, error) {
	if u.uow == nil {
		return OwnHintView{}, model.ErrPlatform.WithMessage("Event transaction is not configured").Err()
	}
	now := time.Now()
	// Like an answer: a finish by hand that is being made is waited for.
	txCtx, txRepo, unit, err := u.answerUnit(ctx, eventID)
	if err != nil {
		return OwnHintView{}, err
	}
	defer unit.Restore()
	// The question first, shared with answers and other hints: a correction that is being made is waited for, and the rows
	// below are taken after it in the order a correction takes them (see submitChallenge).
	if err = eventCorrectionRepo.New(txRepo).LockShared(txCtx, challengeID); err != nil {
		return OwnHintView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to lock the question").Err()
	}
	access, err := u.loadTeamAccess(txCtx, accessReposOn(txRepo), eventID, userID, now, participantModel.ErrParticipantAccessForbidden.Err())
	if err != nil {
		return OwnHintView{}, err
	}
	if err = access.lockStanding(txCtx); err != nil {
		return OwnHintView{}, err
	}
	// One rule for every path: a hint is the team's own business, so the same locks as an answer apply (publication, the
	// part, what it waits for, what the person still has to confirm), and a hint after the end is free.
	decision, _, err := access.task(txCtx, challengeID)
	if err != nil {
		return OwnHintView{}, err
	}
	if err = refusal(decision, actionHint); err != nil {
		return OwnHintView{}, err
	}
	status := access.Status
	config, err := eventConfigRepo.New(txRepo).Get(txCtx, eventID)
	if err != nil {
		return OwnHintView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get event config").Err()
	}
	teamChallenges := teamChallengeRepo.New(txRepo)
	state, err := teamChallenges.HintState(txCtx, access.TeamID, challengeID, now)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return OwnHintView{}, eventChallengeModel.ErrEventChallengeNotFound.Err()
		}
		return OwnHintView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get team challenge").Err()
	}
	if !state.HintsEnabled {
		return OwnHintView{}, eventChallengeModel.ErrEventChallengeHintsDisabled.Err()
	}
	board := eventChallengeModel.EventChallenge{Hints: state.BoardHints, HintCosts: state.HintCosts}
	cost, found := board.HintCost(hintID)
	text, hasText := teamChallengeModel.HintText(state.TeamHints, hintID)
	if !found || !hasText {
		return OwnHintView{}, eventChallengeModel.ErrEventChallengeHintNotFound.Err()
	}
	if state.Solved || status == eventModel.LifecycleFinished {
		cost = 0
	}
	if seenCost != nil && *seenCost != cost {
		unlocks, listErr := teamChallenges.TeamUnlocks(txCtx, access.TeamID)
		if listErr != nil {
			return OwnHintView{}, model.ErrPlatform.WithError(listErr).WithMessage("Failed to list hint unlocks").Err()
		}
		if !slices.ContainsFunc(unlocks, func(row teamChallengeRepo.HintUnlock) bool {
			return row.EventChallengeID == challengeID && row.HintID == hintID
		}) {
			return OwnHintView{ID: hintID, Cost: cost, Level: hintLevel(state.BoardHints, hintID)}, nil
		}
	}
	unlock, err := teamChallenges.Unlock(txCtx, state, hintID, userID, now, cost)
	if err != nil {
		return OwnHintView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to unlock hint").Err()
	}
	if unlock.Created && unlock.Cost > 0 && config.HintChargeMode == eventConfigModel.HintChargeBalance {
		if err = recordScoreboardRecalculation(txCtx, txRepo, eventID); err != nil {
			return OwnHintView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to record result change").Err()
		}
	}
	if err = unit.Save(); err != nil {
		return OwnHintView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to unlock hint").Err()
	}
	at := unlock.UnlockedAt
	return OwnHintView{ID: hintID, Cost: unlock.Cost, Unlocked: true, Content: &text, UnlockedAt: &at, Level: hintLevel(state.BoardHints, hintID)}, nil
}

func hintLevel(hints []eventChallengeModel.Hint, hintID uuid.UUID) string {
	for _, hint := range hints {
		if hint.ID == hintID {
			return string(hint.Level)
		}
	}
	return ""
}

type hintUnlockKey struct {
	challengeID, hintID uuid.UUID
}

func (u *EventUseCase) teamUnlocks(ctx context.Context, teamID uuid.UUID) (map[hintUnlockKey]teamChallengeRepo.HintUnlock, error) {
	rows, err := u.teamChallenges.TeamUnlocks(ctx, teamID)
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to list hint unlocks").Err()
	}
	out := make(map[hintUnlockKey]teamChallengeRepo.HintUnlock, len(rows))
	for _, row := range rows {
		out[hintUnlockKey{row.EventChallengeID, row.HintID}] = row
	}
	return out, nil
}

// boardHints projects a challenge's hints for a board: the cost a team pays
// now (paid cost once unlocked), the text only when unlocked or revealed
// (moderators board). Hidden when hints are disabled or the challenge is
// locked.
func boardHints(row teamChallengeRepo.PublishedChallenge, unlocks map[hintUnlockKey]teamChallengeRepo.HintUnlock, reveal, locked bool) ([]OwnHintView, int32) {
	out := make([]OwnHintView, 0)
	if !row.HintsEnabled || locked {
		return out, 0
	}
	board := eventChallengeModel.EventChallenge{Hints: row.BoardHints, HintCosts: row.HintCosts}
	total := int32(0)
	for _, hint := range row.BoardHints {
		cost, _ := board.HintCost(hint.ID)
		view := OwnHintView{ID: hint.ID, Level: string(hint.Level), Cost: cost}
		text, hasText := teamChallengeModel.HintText(row.Challenge.Hints, hint.ID)
		if unlock, ok := unlocks[hintUnlockKey{row.Challenge.EventChallengeID, hint.ID}]; ok {
			at := unlock.UnlockedAt
			view.Unlocked, view.UnlockedAt, view.UnlockedByName, view.Cost = true, &at, unlock.UnlockedByName, unlock.Cost
			total += unlock.Cost
		}
		if hasText && (view.Unlocked || reveal) {
			content := text
			view.Content = &content
		}
		out = append(out, view)
	}
	return out, total
}
