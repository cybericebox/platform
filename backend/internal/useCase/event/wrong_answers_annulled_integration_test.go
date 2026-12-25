package event_test

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
)

// The right value whose solve a person annulled is never a wrong answer: it makes no suspicion (shared wrong values, pairs
// of teams), no figure of wrong answers and no "same wrong answer" of the pulse (the counters of attempts still count it).
// Wrong answers to a question checked by value do count: the control.
func TestWrongAnswers_AnAnnulledRightValueIsNeverWrong(t *testing.T) {
	for _, tc := range []struct {
		name     string
		annulled bool
	}{{"answers checked by value", false}, {"the right value, annulled by a person", true}} {
		t.Run(tc.name, func(t *testing.T) {
			p := newPulseFixture(t)
			ctx := context.Background()
			blue, red := p.blueID, p.redID
			green, greenUser := p.team(t, "Green")
			var blueUser, redUser uuid.UUID
			for team, dst := range map[uuid.UUID]*uuid.UUID{blue: &blueUser, red: &redUser} {
				if err := p.db.Pool.QueryRow(ctx, `SELECT captain_id FROM event_teams WHERE id = $1`, team).Scan(dst); err != nil {
					t.Fatal(err)
				}
			}
			text := "the same long answer of three teams"
			if tc.annulled {
				text = "ICE{x}"
			}
			at := p.start.Add(10 * time.Minute)
			// One answer of each team; the annulled ones are rejected by a person (decision 2).
			var attempts []uuid.UUID
			for _, one := range []struct {
				team, user uuid.UUID
			}{{blue, blueUser}, {red, redUser}, {green, greenUser}} {
				tcID := p.teamChallenge(t, one.team, p.staticChallenge)
				id := uuid.Must(uuid.NewV7())
				p.exec(t, `INSERT INTO challenge_attempts (id, event_id, event_team_id, team_challenge_id, user_id, answer, correct, received_at, created_at)
					VALUES ($1, $2, $3, $4, $5, $6, $8, $7, $7)`, id, p.eventID, one.team, tcID, one.user, text, at, tc.annulled)
				if tc.annulled {
					p.exec(t, `INSERT INTO challenge_attempt_decisions (id, challenge_attempt_id, decision, reason, decided_by, decided_at)
						VALUES ($1, $2, 2, 'read', $3, $4)`, uuid.Must(uuid.NewV7()), id, blueUser, at.Add(time.Minute))
				}
				attempts = append(attempts, id)
			}
			// The four readers of a suspicion or a common wrong value; the counters of attempts (judged wrong) stay as they are.
			want, counted := 0, 3
			if !tc.annulled {
				want = 1
			}

			shared, err := p.db.Queries.ListFairPlaySharedWrongAnswers(ctx, p.eventID)
			if err != nil {
				t.Fatal(err)
			}
			if (len(shared) > 0) != (want > 0) {
				t.Fatalf("shared wrong values = %+v", shared)
			}
			pairs, err := p.db.Queries.ListFairplayBehaviourPairs(ctx, postgres.ListFairplayBehaviourPairsParams{EventID: p.eventID, Since: p.start})
			if err != nil {
				t.Fatal(err)
			}
			sharedPairs := 0
			for _, pair := range pairs {
				if pair.Reason == "shared_wrong" {
					sharedPairs++
				}
			}
			if (sharedPairs > 0) != (want > 0) {
				t.Fatalf("pairs with a shared wrong value = %d", sharedPairs)
			}
			pulse, err := p.uc.GetRunPulse(ctx, p.eventID)
			if err != nil {
				t.Fatal(err)
			}
			if len(pulse.SameWrongAnswers) != want {
				t.Fatalf("same wrong answers of the pulse = %+v", pulse.SameWrongAnswers)
			}
			rows, err := p.db.Queries.ListEventAnalyticsTaskWrongAnswers(ctx, postgres.ListEventAnalyticsTaskWrongAnswersParams{EventID: p.eventID, ChallengeID: p.staticChallenge, FromAt: p.start, ToAt: p.clock, RowLimit: 10})
			if err != nil {
				t.Fatal(err)
			}
			if len(rows) != counted/3 {
				t.Fatalf("the common wrong answers of the task = %+v", rows)
			}
			var wrong int
			if err = p.db.Pool.QueryRow(ctx, `SELECT count(*) FROM effective_challenge_attempts WHERE event_id = $1 AND judged_wrong`, p.eventID).Scan(&wrong); err != nil {
				t.Fatal(err)
			}
			if wrong != counted {
				t.Fatalf("judged wrong = %d of %d", wrong, len(attempts))
			}
		})
	}
}
