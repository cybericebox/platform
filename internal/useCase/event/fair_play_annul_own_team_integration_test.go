package event_test

import (
	"context"
	"testing"

	"github.com/stretchr/testify/require"

)

// An organiser who is a member of the team may annul its solve.
func TestAnnulSolve_AnOrganiserOfTheTeamMayAnnulItsSolve(t *testing.T) {
	f := newFairPlayFixture(t)
	ctx := context.Background()
	f.send(t, f.captainID, f.staticChallenge, "ICE{wrong}")
	_, err := f.db.Pool.Exec(ctx, "UPDATE team_challenges SET expected_flag = 'ICE{blue-own-flag-0042}' WHERE event_team_id = $1 AND event_challenge_id = $2", f.blueID, f.staticChallenge)
	require.NoError(t, err)
	f.send(t, f.captainID, f.staticChallenge, "ICE{blue-own-flag-0042}")
	_, err = f.uc.AnnulSolve(ctx, f.eventID, f.blueID, f.staticChallenge, "my own team", f.captainID)
	require.NoError(t, err)
}
