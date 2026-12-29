package postgres_test

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
)

// A hidden team (the organisers' one too) makes no violations: the same wrong answer and a solve right after pair no
// team with it.
func TestFairplayPairsLeaveHiddenTeamsOut(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	f := anSeed(t, db, "fphidden")
	at := anStart.Add(time.Minute)
	for _, a := range []struct{ team, teamChallenge uuid.UUID }{{f.team, f.teamChallenge}, {f.moderators, f.modChallenge}} {
		rtExec(t, db, `INSERT INTO challenge_attempts (id, event_id, event_team_id, team_challenge_id, user_id, answer, correct, received_at, created_at)
			VALUES ($1, $2, $3, $4, $5, 'ICE{shared-wrong}', false, $6, $6)`, uuid.Must(uuid.NewV7()), f.event, a.team, a.teamChallenge, f.user, at)
		rtExec(t, db, `INSERT INTO team_challenge_solves (team_challenge_id, solved_at) VALUES ($1, $2)`, a.teamChallenge, at)
	}
	pairs := func() int {
		rows, err := db.Queries.ListFairplayBehaviourPairs(ctx, postgres.ListFairplayBehaviourPairsParams{EventID: f.event, Since: anStart})
		if err != nil {
			t.Fatal(err)
		}
		return len(rows)
	}
	if n := pairs(); n != 0 {
		t.Fatalf("pairs with the organisers' team = %d", n)
	}
	// The same two teams do pair when neither is hidden: the test sees what it says it does.
	rtExec(t, db, `UPDATE event_teams SET hidden = false, moderators = false WHERE id = $1`, f.moderators)
	if n := pairs(); n != 2 {
		t.Fatalf("pairs of two open teams = %d, want the shared wrong answer and the quick solve", n)
	}
}
