package postgres_test

import (
	"context"
	"testing"
	"time"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
)

// The lists an organizer or the person reads name the solo team of an individual event by the person (the pseudonym), never by the
// technical name stored on the team.
func TestOrganizerListsUseThePublicNameOfASoloTeam(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	f := anSeed(t, db, "solonames")
	setHintChargeMode(t, db, f.event, 0)
	rtExec(t, db, `UPDATE event_configs SET allow_pseudonyms = true WHERE event_id = $1`, f.event)
	solo := ctNewTeam(t, db, f, "Solo-technical-name", false, true)
	rtExec(t, db, `UPDATE event_teams SET individual = true WHERE id = $1`, solo.id)
	rtExec(t, db, `UPDATE event_participants SET pseudonym = 'Fox' WHERE event_id = $1 AND user_id = $2`, f.event, solo.user)
	rtExec(t, db, `INSERT INTO team_challenge_solves (team_challenge_id, solved_at) VALUES ($1, $2)`, solo.board, anStart.Add(time.Minute))

	feed, err := db.Queries.ListEventAnalyticsFeed(ctx, postgres.ListEventAnalyticsFeedParams{EventID: f.event, RowLimit: 20})
	if err != nil {
		t.Fatal(err)
	}
	seen := 0
	for _, item := range feed {
		if item.TeamID == solo.id {
			seen++
			if item.TeamName != "Fox" {
				t.Fatalf("the feed names the solo team %q", item.TeamName)
			}
		}
	}
	if seen == 0 {
		t.Fatalf("the solo team is not in the feed: %+v", feed)
	}

	parts, err := db.Queries.ListUserParticipations(ctx, solo.user)
	if err != nil {
		t.Fatal(err)
	}
	for _, p := range parts {
		if p.EventID == f.event && p.TeamName != "Fox" {
			t.Fatalf("the person's participation names the solo team %q", p.TeamName)
		}
	}
}
