package event_test

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/backend/internal/delivery/repository/postgres"
)

// A reviewed answer is a text a person reads: while it waits, after it is credited and after it is returned it is never a
// wrong answer, so it never makes a suspicion (shared wrong values, pairs of teams), a figure of wrong answers or a "same
// wrong answer" of the pulse. The same answers sent to a question that is checked by value do count: the control.
func TestWrongAnswers_AReviewedAnswerIsNeverWrong(t *testing.T) {
	for _, tc := range []struct {
		name     string
		reviewed bool
	}{{"reviewed answers", true}, {"answers checked by value", false}} {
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
			const text = "the same long answer of three teams"
			at := p.start.Add(10 * time.Minute)
			// One answer of each team; for reviewed ones: waiting, credited and returned by a person (decision 1 and 2).
			var attempts []uuid.UUID
			for _, one := range []struct {
				team, user uuid.UUID
				decision   int
			}{{blue, blueUser, 0}, {red, redUser, 1}, {green, greenUser, 2}} {
				tcID := p.teamChallenge(t, one.team, p.staticChallenge)
				id := uuid.Must(uuid.NewV7())
				p.exec(t, `INSERT INTO challenge_attempts (id, event_id, event_team_id, team_challenge_id, user_id, answer, correct, reviewed, received_at, created_at)
					VALUES ($1, $2, $3, $4, $5, $6, false, $7, $8, $8)`, id, p.eventID, one.team, tcID, one.user, text, tc.reviewed, at)
				if tc.reviewed && one.decision != 0 {
					p.exec(t, `INSERT INTO challenge_attempt_decisions (id, challenge_attempt_id, decision, reason, decided_by, decided_at)
						VALUES ($1, $2, $3, 'read', $4, $5)`, uuid.Must(uuid.NewV7()), id, one.decision, blueUser, at.Add(time.Minute))
				}
				attempts = append(attempts, id)
			}
			want := 0
			if !tc.reviewed {
				want = 1
			}

			shared, err := p.db.Queries.ListFairPlaySharedWrongAnswers(ctx, p.eventID)
			if err != nil {
				t.Fatal(err)
			}
			if (len(shared) > 0) != !tc.reviewed {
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
			if (sharedPairs > 0) != !tc.reviewed {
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
			if len(rows) != want {
				t.Fatalf("the common wrong answers of the task = %+v", rows)
			}
			var wrong int
			if err = p.db.Pool.QueryRow(ctx, `SELECT count(*) FROM effective_challenge_attempts WHERE event_id = $1 AND judged_wrong`, p.eventID).Scan(&wrong); err != nil {
				t.Fatal(err)
			}
			if tc.reviewed && wrong != 0 || !tc.reviewed && wrong != len(attempts) {
				t.Fatalf("judged wrong = %d of %d", wrong, len(attempts))
			}
		})
	}
}
