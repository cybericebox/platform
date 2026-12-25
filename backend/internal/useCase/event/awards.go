package event

import (
	"context"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/challengeAttemptRepo"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
)

// solveMovesOthers reports whether a solve of this task, or taking one back, changes the points of other teams
// (popularity and ladder scoring): live clients then load the results again instead of applying one team's change.
// Points themselves are never stored: the results compute them from the solves and the settings in force.
func solveMovesOthers(ctx context.Context, attempts *challengeAttemptRepo.Repository, teamChallengeID uuid.UUID) (bool, error) {
	scoring, err := attempts.GetScoringContext(ctx, teamChallengeID)
	if err != nil {
		return false, err
	}
	profile := eventModel.TaskScoringProfile(scoring.EventProfile, scoring.LocalProfile, scoring.ForceEventScoring, scoring.Flag)
	return profile.Mode == eventModel.ScoringPopularityCurve || profile.Mode == eventModel.ScoringFirstSolvesLadder, nil
}
