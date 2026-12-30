package postgres_test

import (
	"context"
	"testing"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
)

// The search of the attempts log finds by a part of the team's or the task's name, and by the answer only when asked to.
func TestCountEventSolutionAttempts_Search(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	f := ltSeed(t, db, "search")
	rtExec(t, db, `UPDATE event_teams SET name = 'Blue Whales' WHERE id = $1`, f.team)
	rtExec(t, db, `UPDATE event_challenges SET snapshot = jsonb_set(snapshot, '{name}', '"Caesar shift"') WHERE id = $1`, f.challenge)
	var teamChallenge uuid.UUID
	if err := db.Pool.QueryRow(ctx, `SELECT id FROM team_challenges WHERE event_team_id = $1 AND event_challenge_id = $2`, f.team, f.challenge).Scan(&teamChallenge); err != nil {
		t.Fatal(err)
	}
	user := uuid.Must(uuid.NewV7())
	rtExec(t, db, `INSERT INTO users (id, email, first_name, last_name, role, status) VALUES ($1, 'search@example.test', 'Olena', 'Koval', 'user', 'active')`, user)
	rtExec(t, db, `INSERT INTO challenge_attempts (id, event_id, event_team_id, team_challenge_id, user_id, answer, correct, received_at, created_at)
VALUES ($1, $2, $3, $4, $5, 'ICE{needle}', false, $6, $6)`, uuid.Must(uuid.NewV7()), f.event, f.team, teamChallenge, user, anStart)

	for _, c := range []struct {
		search  string
		answers bool
		want    int64
	}{{"", false, 1}, {"whales", false, 1}, {"KOVAL", false, 1}, {"caesar", false, 1}, {"needle", false, 0}, {"ICE{needle}", false, 0}, {"needle", true, 1}, {"%", true, 0}} {
		n, err := db.Queries.CountEventSolutionAttempts(ctx, postgres.CountEventSolutionAttemptsParams{EventID: f.event, Search: c.search, SearchAnswers: c.answers})
		if err != nil || n != c.want {
			t.Fatalf("search %q answers=%v: %d %v, want %d", c.search, c.answers, n, err, c.want)
		}
	}
}
