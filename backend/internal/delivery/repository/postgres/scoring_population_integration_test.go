package postgres_test

import (
	"context"
	"fmt"
	"math/rand"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/exerciseRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
)

// spChallenge attaches one more task (a big task of its own) to the event.
func spChallenge(t *testing.T, db *testhelpers.TestDB, eventID uuid.UUID, name string, points int32) uuid.UUID {
	t.Helper()
	ctx := context.Background()
	exercises := exerciseRepo.New(db.Queries)
	exercise := mustCreateExercise(t, exercises, name)
	draft, err := exercises.ForceUpsertDraft(ctx, exercise.ID, uuid.Must(uuid.NewV7()), exerciseModel.ExerciseVersion{Variants: itVariants()}, itNow, uuid.NullUUID{})
	if err != nil {
		t.Fatalf("save exercise draft: %v", err)
	}
	published, err := exercises.Publish(ctx, exercise.ID, itNow)
	if err != nil {
		t.Fatalf("publish exercise: %v", err)
	}
	set, err := db.Queries.CreateEventExercise(ctx, postgres.CreateEventExerciseParams{ID: uuid.Must(uuid.NewV7()), EventID: eventID, ExerciseID: exercise.ID, ExerciseVersionID: draft.ID, CreatedAt: itNow})
	if err != nil {
		t.Fatalf("attach exercise: %v", err)
	}
	challenge, err := db.Queries.CreateEventChallenge(ctx, postgres.CreateEventChallengeParams{ID: uuid.Must(uuid.NewV7()), EventExerciseID: set.ID, TaskID: published.Variants[0].Tasks[0].ID,
		Points: points, Snapshot: []byte(`{}`), CreatedAt: itNow})
	if err != nil {
		t.Fatalf("create challenge: %v", err)
	}
	return challenge.ID
}

// installOldScoring puts the scoring function of 0275 beside the new one as event_solved_scores_at_old.
func installOldScoring(t *testing.T, db *testhelpers.TestDB) {
	t.Helper()
	raw, err := os.ReadFile("migrations/0275_question_corrections.up.sql")
	if err != nil {
		t.Fatal(err)
	}
	text := string(raw)
	start := strings.Index(text, "CREATE OR REPLACE FUNCTION event_solved_scores_at(")
	end := start + strings.Index(text[start:], "$$;") + 3
	fn := strings.Replace(text[start:end], "event_solved_scores_at(", "event_solved_scores_at_old(", 1)
	// The row type has gained the bonus since: the old function states its own columns.
	fn = strings.Replace(fn, "RETURNS SETOF event_solved_score", "RETURNS TABLE (event_id uuid, event_team_id uuid, team_challenge_id uuid, event_challenge_id uuid, solved_at timestamptz, points integer, solve boolean)", 1)
	// The values have one source since: a task's own points, the lowest of a dynamic mode a percent of them. Everything
	// else of the formula is unchanged, and that is what is compared.
	for old, new := range map[string]string{
		// Awards are not stored any more: the value of the task stands where the award stood (time decay, which used
		// them, is not part of the scenarios).
		`solved.awarded_points`: `NULL::integer AS awarded_points`,
		`CASE WHEN e.static_points IS NOT NULL AND e.scoring_mode = 0
                     AND (e.force_event_scoring OR ec.scoring_mode IS NULL)
                THEN e.static_points ELSE ec.points END AS static_points`: `ec.points AS static_points`,
		`CASE WHEN e.force_event_scoring OR ec.scoring_mode IS NULL THEN e.dynamic_min_points ELSE ec.dynamic_min_points END AS min_points`: `round(ec.points * (CASE WHEN e.force_event_scoring OR ec.scoring_mode IS NULL THEN e.dynamic_min_percent ELSE ec.dynamic_min_percent END) / 100.0)::integer AS min_points`,
		`CASE WHEN e.force_event_scoring OR ec.scoring_mode IS NULL THEN e.dynamic_max_points ELSE ec.dynamic_max_points END AS max_points`: `ec.points AS max_points`,
	} {
		if !strings.Contains(fn, old) {
			t.Fatalf("the old function has no %q", old)
		}
		fn = strings.Replace(fn, old, new, 1)
	}
	rtExec(t, db, fn)
}

// scoringScenario builds an event with every kind of thing the scoring function reads, from one seed.
func scoringScenario(t *testing.T, db *testhelpers.TestDB, seed int64) (event uuid.UUID, cutoff time.Time, include uuid.UUID, solves int) {
	t.Helper()
	ctx := context.Background()
	rnd := rand.New(rand.NewSource(seed))
	f := anSeed(t, db, fmt.Sprintf("scoring%d", seed))
	event = f.event
	cutoff = anStart.Add(time.Duration(60+rnd.Intn(120)) * time.Minute)

	// the event's own scoring: static (maybe with its own value), popularity or ladder, maybe forced over the tasks
	mode := rnd.Intn(3)
	rtExec(t, db, `UPDATE events SET scoring_mode = $2, dynamic_algorithm = $3, dynamic_min_percent = $4, dynamic_floor_at_percent = $5,
force_event_scoring = $6 WHERE id = $1`, event, mode, rnd.Intn(3), rnd.Intn(101), 1+rnd.Intn(100), rnd.Intn(2) == 0)
	charge := rnd.Intn(2)
	setHintChargeMode(t, db, event, charge)

	teams := []uuid.UUID{f.team, f.moderators}
	for i := range 6 + rnd.Intn(8) {
		team := ctNewTeam(t, db, f, fmt.Sprintf("Team scoring %d-%02d", seed, i), rnd.Intn(4) == 0, true)
		teams = append(teams, team.id)
	}
	if rnd.Intn(2) == 0 {
		rtExec(t, db, `INSERT INTO event_scoring_populations (event_id, units_count, captured_at) VALUES ($1, $2, $3)`, event, 2+rnd.Intn(30), anStart)
	}
	var challenges []uuid.UUID
	for i := range 6 + rnd.Intn(5) {
		id := spChallenge(t, db, event, fmt.Sprintf("Scoring %d-%d", seed, i), int32(10+rnd.Intn(200)))
		challenges = append(challenges, id)
		switch rnd.Intn(4) {
		case 0:
			rtExec(t, db, `UPDATE event_challenges SET scoring_mode = 0 WHERE id = $1`, id)
		case 1, 2:
			rtExec(t, db, `UPDATE event_challenges SET scoring_mode = $2, dynamic_algorithm = $3, dynamic_min_percent = $4, dynamic_floor_at_percent = $5 WHERE id = $1`,
				id, 1+rnd.Intn(2), rnd.Intn(3), rnd.Intn(101), 1+rnd.Intn(100))
		}
		rtExec(t, db, `UPDATE event_challenges SET published = true WHERE id = $1`, id)
	}
	// boards, solves, hints
	rtExec(t, db, `
INSERT INTO team_challenges (id, event_id, event_team_id, event_challenge_id, variant_index, snapshot, expected_flag, readiness, created_at)
SELECT gen_random_uuid(), $1, t.id, ec.id, 0, '{}'::jsonb, 'ICE{x}', 2, $2
FROM event_teams t CROSS JOIN event_challenges ec JOIN event_exercises ee ON ee.id = ec.event_exercise_id AND ee.event_id = $1
WHERE t.event_id = $1 AND NOT EXISTS (SELECT 1 FROM team_challenges x WHERE x.event_team_id = t.id AND x.event_challenge_id = ec.id)`, event, anStart)
	rtExec(t, db, `SELECT setseed($1)`, float64(seed%1000)/1000)
	rtExec(t, db, `
INSERT INTO team_challenge_solves (team_challenge_id, solved_at)
SELECT tc.id, $2::timestamptz + random() * interval '4 hours'
FROM team_challenges tc WHERE tc.event_id = $1 AND random() < 0.6`, event, anStart)
	rtExec(t, db, `
INSERT INTO team_challenge_hint_unlocks (team_challenge_id, hint_id, event_id, event_team_id, event_challenge_id, unlocked_by, unlocked_at, cost)
SELECT tc.id, gen_random_uuid(), tc.event_id, tc.event_team_id, tc.event_challenge_id, $3, $2::timestamptz + random() * interval '4 hours', 1 + (random() * 30)::int
FROM team_challenges tc WHERE tc.event_id = $1 AND random() < 0.35`, event, anStart, f.user)
	// corrections: a question withdrawn with the points kept (frozen), one withdrawn for everybody, one withdrawal undone, a correction that refunds hints
	correction := func(challenge uuid.UUID, kind int, withdraw any, undoes any) uuid.UUID {
		id := uuid.Must(uuid.NewV7())
		answer := any(nil)
		if kind == 1 {
			answer = "other"
		}
		rtExec(t, db, `INSERT INTO event_question_corrections (id, event_id, event_challenge_id, kind, answer, withdraw_mode, undoes_id, reason, created_by, created_at)
VALUES ($1, $2, $3, $4, $5, $6, $7, 'test', $8, $9)`, id, event, challenge, kind, answer, withdraw, undoes, f.user, anStart)
		return id
	}
	if len(challenges) >= 5 {
		kept := correction(challenges[0], 2, 1, nil)
		rtExec(t, db, `INSERT INTO event_correction_frozen_points (correction_id, team_challenge_id, points)
SELECT $1, tc.id, 7 + (random() * 90)::int FROM team_challenges tc JOIN team_challenge_solves s ON s.team_challenge_id = tc.id WHERE tc.event_challenge_id = $2 AND random() < 0.8`, kept, challenges[0])
		correction(challenges[1], 2, 2, nil)
		undone := correction(challenges[2], 2, 2, nil)
		correction(challenges[2], 3, nil, undone)
		refunds := correction(challenges[3], 1, nil, nil)
		rtExec(t, db, `INSERT INTO event_correction_hint_refunds (correction_id, team_challenge_id, hint_id)
SELECT $1, u.team_challenge_id, u.hint_id FROM team_challenge_hint_unlocks u WHERE u.event_challenge_id = $2 AND random() < 0.6`, refunds, challenges[3])
		correction(challenges[4], 1, nil, nil)
	}
	_ = db.Pool.QueryRow(ctx, `SELECT count(*) FROM team_challenge_solves s JOIN team_challenges tc ON tc.id = s.team_challenge_id WHERE tc.event_id = $1`, event).Scan(&solves)
	return event, cutoff, teams[2+rnd.Intn(len(teams)-2)], solves
}

// Everything the old function read; the bonus is off in these scenarios.
const spColumns = "event_id, event_team_id, team_challenge_id, event_challenge_id, solved_at, points, solve"

// The faster scoring function gives exactly the rows of the one of 0275, on random events with every kind of thing the formula reads:
// static, popularity and ladder points (of the event and of a task), hidden teams, the moderators' team, a fixed population,
// hints in both modes, withdrawn questions (points kept and nobody's), an undone withdrawal and refunded hints; live, cut and with an own team.
func TestScoringPopulationOnceGivesTheSameRows(t *testing.T) {
	ctx := context.Background()
	for seed := int64(1); seed <= 8; seed++ {
		// one database per scenario: the catalogue wants unique names of exercises
		db := testhelpers.SetupTestDB(t)
		installOldScoring(t, db)
		event, cutoff, own, solves := scoringScenario(t, db, seed)
		for _, c := range []struct {
			name   string
			cutoff any
			own    any
		}{{"live", nil, nil}, {"cut", cutoff, nil}, {"cut with an own team", cutoff, own}} {
			var rows, onlyNew, onlyOld int
			if err := db.Pool.QueryRow(ctx, `SELECT count(*) FROM event_solved_scores_at($1, $2, $3)`, event, c.cutoff, c.own).Scan(&rows); err != nil {
				t.Fatal(err)
			}
			if err := db.Pool.QueryRow(ctx, `SELECT count(*) FROM (SELECT `+spColumns+` FROM event_solved_scores_at($1, $2, $3) EXCEPT ALL SELECT `+spColumns+` FROM event_solved_scores_at_old($1, $2, $3)) d`, event, c.cutoff, c.own).Scan(&onlyNew); err != nil {
				t.Fatal(err)
			}
			if err := db.Pool.QueryRow(ctx, `SELECT count(*) FROM (SELECT `+spColumns+` FROM event_solved_scores_at_old($1, $2, $3) EXCEPT ALL SELECT `+spColumns+` FROM event_solved_scores_at($1, $2, $3)) d`, event, c.cutoff, c.own).Scan(&onlyOld); err != nil {
				t.Fatal(err)
			}
			if onlyNew != 0 || onlyOld != 0 {
				t.Errorf("seed %d %s: %d rows only in the new function, %d only in the old one (of %d)", seed, c.name, onlyNew, onlyOld, rows)
			}
			if rows == 0 && c.name == "live" {
				t.Errorf("seed %d: the scenario has no scored rows (%d solves)", seed, solves)
			}
		}
	}
}
