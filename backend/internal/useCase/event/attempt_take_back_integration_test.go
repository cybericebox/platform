package event_test

import (
	"context"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	challengeAttemptModel "github.com/cybericebox/platform/backend/internal/model/challengeAttempt"
	eventUseCase "github.com/cybericebox/platform/backend/internal/useCase/event"
)

// «Не зараховувати» takes back one answer or all of a team's answers; «Зарахувати» brings the task back after either.
func TestTakeBackAnAttempt_AcceptRestoresTheSolveAfterEitherWay(t *testing.T) {
	f := newFairPlayFixture(t)
	ctx := context.Background()
	_, err := f.db.Pool.Exec(ctx, "UPDATE team_challenges SET expected_flag = 'ICE{blue-own-flag-0042}' WHERE event_team_id = $1 AND event_challenge_id = $2", f.blueID, f.staticChallenge)
	require.NoError(t, err)
	f.send(t, f.captainID, f.staticChallenge, "ICE{blue-own-flag-0042}")
	var attemptID uuid.UUID
	require.NoError(t, f.db.Pool.QueryRow(ctx, "SELECT id FROM challenge_attempts ORDER BY received_at DESC LIMIT 1").Scan(&attemptID))
	solved := func() bool {
		var is bool
		require.NoError(t, f.db.Pool.QueryRow(ctx, "SELECT EXISTS (SELECT 1 FROM team_challenge_solves s JOIN team_challenges tc ON tc.id = s.team_challenge_id WHERE tc.event_team_id = $1 AND tc.event_challenge_id = $2)", f.blueID, f.staticChallenge).Scan(&is))
		return is
	}
	decide := func(decision challengeAttemptModel.Decision, reason string) {
		_, err := f.uc.DecideSolutionAttempt(ctx, f.eventID, attemptID, eventUseCase.DecideSolutionAttemptInput{Decision: decision, Reason: reason, DecidedBy: f.captainID})
		require.NoError(t, err)
	}
	require.True(t, solved())

	decide(challengeAttemptModel.DecisionRejected, "one")
	require.False(t, solved())
	decide(challengeAttemptModel.DecisionAccepted, "back")
	require.True(t, solved())

	_, err = f.uc.AnnulSolve(ctx, f.eventID, f.blueID, f.staticChallenge, "all", f.captainID)
	require.NoError(t, err)
	require.False(t, solved())
	decide(challengeAttemptModel.DecisionAccepted, "back again")
	require.True(t, solved())
}
