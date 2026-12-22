package event_test

import (
	"context"
	"testing"

	"github.com/stretchr/testify/require"

	fairPlayCaseModel "github.com/cybericebox/backend/internal/model/fairPlayCase"
)

// The decision of a case refuses a person of the team (refuseOwnTeam), but the route that annuls a solve by the same key has
// no case and no such check: a person who is, or was, a member of the team annuls its solve.
func TestAnnulSolve_NobodyAnnulsTheSolveOfTheirOwnTeam(t *testing.T) {
	f := newFairPlayFixture(t)
	ctx := context.Background()
	f.send(t, f.captainID, f.staticChallenge, "ICE{wrong}")
	_, err := f.db.Pool.Exec(ctx, "UPDATE team_challenges SET expected_flag = 'ICE{blue-own-flag-0042}' WHERE event_team_id = $1 AND event_challenge_id = $2", f.blueID, f.staticChallenge)
	require.NoError(t, err)
	f.send(t, f.captainID, f.staticChallenge, "ICE{blue-own-flag-0042}")
	_, err = f.uc.AnnulSolve(ctx, f.eventID, f.blueID, f.staticChallenge, "my own team", f.captainID)
	require.ErrorIs(t, err, fairPlayCaseModel.ErrFairPlayOwnTeam.Err(), "a member of Blue annulled the solve of Blue")
}
