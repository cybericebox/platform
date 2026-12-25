package postgres_test

import (
	"context"
	"fmt"
	"math"
	"math/rand"
	"sort"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/exerciseRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
)

// ratingChallenge attaches one more task to the event, worth points, in the part (nil: outside every part).
func ratingChallenge(t *testing.T, db *testhelpers.TestDB, eventID uuid.UUID, name string, points int32, part *uuid.UUID) uuid.UUID {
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
	if part != nil {
		rtExec(t, db, `UPDATE event_exercises SET stage_id = $2 WHERE id = $1`, set.ID, *part)
	}
	return challenge.ID
}

// ratingBoards gives every team a board of every task and solves some of them at random moments inside the event.
func ratingBoards(t *testing.T, db *testhelpers.TestDB, eventID uuid.UUID, solveShare float64, seed int64) {
	t.Helper()
	rtExec(t, db, `SELECT setseed($1)`, math.Mod(float64(seed), 1000)/1000)
	rtExec(t, db, `
INSERT INTO team_challenges (id, event_id, event_team_id, event_challenge_id, variant_index, snapshot, expected_flag, readiness, created_at)
SELECT gen_random_uuid(), $1, t.id, ec.id, 0, '{}'::jsonb, 'ICE{x}', 2, $2
FROM event_teams t
CROSS JOIN event_challenges ec
JOIN event_exercises ee ON ee.id = ec.event_exercise_id AND ee.event_id = $1
WHERE t.event_id = $1
  AND NOT EXISTS (SELECT 1 FROM team_challenges x WHERE x.event_team_id = t.id AND x.event_challenge_id = ec.id)`, eventID, anStart)
	rtExec(t, db, `
INSERT INTO team_challenge_solves (team_challenge_id, solved_at)
SELECT tc.id, $2::timestamptz + random() * interval '3 hours'
FROM team_challenges tc
WHERE tc.event_id = $1 AND random() < $3
ON CONFLICT DO NOTHING`, eventID, anStart, solveShare)
}

func pgTime(at time.Time) pgtype.Timestamptz { return pgtype.Timestamptz{Time: at, Valid: true} }

type ratingCellRow struct {
	team                     uuid.UUID
	stage                    uuid.UUID
	weight                   int32
	points                   int64
	partRating, overallValue float64
	partPlace, overallPlace  int32
}

func ratingRead(t *testing.T, db *testhelpers.TestDB, eventID uuid.UUID, cutoff time.Time) []ratingCellRow {
	t.Helper()
	rows, err := db.Queries.ListEventRatingCells(context.Background(), postgres.ListEventRatingCellsParams{EventID: eventID, Cutoff: pgTime(cutoff)})
	if err != nil {
		t.Fatalf("rating cells: %v", err)
	}
	out := make([]ratingCellRow, 0, len(rows))
	for _, r := range rows {
		out = append(out, ratingCellRow{team: r.TeamID, stage: r.StageID, weight: r.Weight, points: r.Points, partRating: r.PartRating, partPlace: r.PartPlace, overallValue: r.OverallRating, overallPlace: r.OverallPlace})
	}
	return out
}

// referenceRating is the rule of the rating written plainly from the raw rows (the specification the SQL function is
// tested against): points per team and part from the solved tasks, best over the counted teams a part includes, 100 * share,
// the weighted mean over the started parts with weight, places by rating then the earlier last solve then the team id.
type refPart struct {
	id     uuid.UUID
	weight int
	teams  map[uuid.UUID]bool // nil: everybody
}

func referenceRating(t *testing.T, db *testhelpers.TestDB, eventID uuid.UUID, parts []refPart, counted []uuid.UUID, cutoff time.Time) (overall map[uuid.UUID]float64, place map[uuid.UUID]int32, perPart map[[2]uuid.UUID]float64) {
	t.Helper()
	type key struct{ team, part uuid.UUID }
	points := map[key]int64{}
	last := map[uuid.UUID]time.Time{}
	rows, err := db.Pool.Query(context.Background(), `
SELECT s.event_team_id, ee.stage_id, s.points, s.solved_at
FROM event_solved_scores_at($1, $2, NULL) s
JOIN event_challenges ec ON ec.id = s.event_challenge_id
JOIN event_exercises ee ON ee.id = ec.event_exercise_id
WHERE ee.stage_id IS NOT NULL`, eventID, cutoff)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	for rows.Next() {
		var team, stage uuid.UUID
		var p int64
		var at time.Time
		if err = rows.Scan(&team, &stage, &p, &at); err != nil {
			t.Fatal(err)
		}
		points[key{team, stage}] += p
		if at.After(last[team]) {
			last[team] = at
		}
	}
	included := func(p refPart, team uuid.UUID) bool { return p.teams == nil || p.teams[team] }
	total := 0
	for _, p := range parts {
		total += p.weight
	}
	overall, place, perPart = map[uuid.UUID]float64{}, map[uuid.UUID]int32{}, map[[2]uuid.UUID]float64{}
	for _, p := range parts {
		var best int64
		for _, team := range counted {
			if included(p, team) && points[key{team, p.id}] > best {
				best = points[key{team, p.id}]
			}
		}
		for _, team := range counted {
			if !included(p, team) {
				continue
			}
			rating := 0.0
			if best > 0 {
				rating = 100 * float64(max(points[key{team, p.id}], 0)) / float64(best)
			}
			perPart[[2]uuid.UUID{team, p.id}] = rating
			overall[team] += float64(p.weight) * rating
		}
	}
	for _, team := range counted {
		if total > 0 {
			overall[team] /= float64(total)
		}
	}
	order := append([]uuid.UUID(nil), counted...)
	sort.Slice(order, func(i, j int) bool {
		a, b := order[i], order[j]
		if math.Abs(overall[a]-overall[b]) > 1e-9 {
			return overall[a] > overall[b]
		}
		la, lb := last[a], last[b]
		switch {
		case la.IsZero() != lb.IsZero():
			return !la.IsZero()
		case !la.Equal(lb):
			return la.Before(lb)
		}
		return a.String() < b.String()
	})
	for i, team := range order {
		place[team] = int32(i + 1)
	}
	return overall, place, perPart
}

// The SQL function and the plain reference agree: weights, a part with chosen teams, a part with weight 0, a part that has
// not started at the cutoff, a part nobody solved anything in, a hidden team and a team that is in no part.
func TestEventRatingMatchesTheReference(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	f := anSeed(t, db, "rating")
	cutoff := stH(10)

	one := stMustStage(t, db, f.event, "One", 0, 1)
	two := stMustStage(t, db, f.event, "Two", 1, 2)
	three := stMustStage(t, db, f.event, "Three", 2, 3)
	four := stMustStage(t, db, f.event, "Four", 3, 4)
	later := stMustStage(t, db, f.event, "Later", 20, 21) // not started at the cutoff
	empty := stMustStage(t, db, f.event, "Empty", 5, 6)   // nobody solves in it
	rtExec(t, db, `UPDATE event_stages SET rating_weight = 3 WHERE id = $1`, one)
	rtExec(t, db, `UPDATE event_stages SET rating_weight = 1 WHERE id = $1`, two)
	rtExec(t, db, `UPDATE event_stages SET rating_weight = 0 WHERE id = $1`, three)
	rtExec(t, db, `UPDATE event_stages SET rating_weight = 2 WHERE id = $1`, four)
	rtExec(t, db, `UPDATE event_stages SET rating_weight = 5 WHERE id = $1`, later)
	rtExec(t, db, `UPDATE event_stages SET rating_weight = 1 WHERE id = $1`, empty)

	var counted []uuid.UUID
	teams := make([]uuid.UUID, 0, 8)
	for i := range 8 {
		team := ctNewTeam(t, db, f, fmt.Sprintf("Team alpha %02d", i), i == 7, true) // the last is hidden
		teams = append(teams, team.id)
		if i != 7 {
			counted = append(counted, team.id)
		}
	}
	// the part Four takes the first four teams only; team 5 takes part in no part but Empty... (it is in everything else)
	chosen := map[uuid.UUID]bool{}
	rtExec(t, db, `UPDATE event_stages SET participants_mode = 1 WHERE id = $1`, four)
	for _, team := range teams[:4] {
		chosen[team] = true
		rtExec(t, db, `INSERT INTO event_stage_teams (stage_id, event_id, team_id, added_at) VALUES ($1, $2, $3, $4)`, four, f.event, team, anStart)
	}
	for i, part := range []uuid.UUID{one, two, three, four, later, one, two, four} {
		for j := range 4 {
			p := part
			ratingChallenge(t, db, f.event, fmt.Sprintf("Task %d-%d", i, j), int32(10*(j+1)), &p)
		}
	}
	ratingChallenge(t, db, f.event, "Outside", 500, nil)
	ratingChallenge(t, db, f.event, "Empty task", 100, &empty)
	ratingBoards(t, db, f.event, 0.5, 7)
	// nobody solves in Empty
	rtExec(t, db, `DELETE FROM team_challenge_solves WHERE team_challenge_id IN (
SELECT tc.id FROM team_challenges tc JOIN event_challenges ec ON ec.id = tc.event_challenge_id JOIN event_exercises ee ON ee.id = ec.event_exercise_id WHERE ee.stage_id = $1)`, empty)
	counted = append([]uuid.UUID(nil), counted...)
	// the seeded team of the fixture counts too (it has a member and no tasks in the parts)
	counted = append(counted, f.team)

	parts := []refPart{{one, 3, nil}, {two, 1, nil}, {four, 2, chosen}, {empty, 1, nil}}
	wantOverall, wantPlace, wantPart := referenceRating(t, db, f.event, parts, counted, cutoff)

	got := ratingRead(t, db, f.event, cutoff)
	seen := map[uuid.UUID]bool{}
	for _, r := range got {
		if !seen[r.team] {
			seen[r.team] = true
			if math.Abs(r.overallValue-wantOverall[r.team]) > 1e-6 {
				t.Errorf("team %s overall = %v, want %v", r.team, r.overallValue, wantOverall[r.team])
			}
			if r.overallPlace != wantPlace[r.team] {
				t.Errorf("team %s place = %d, want %d", r.team, r.overallPlace, wantPlace[r.team])
			}
		}
		if r.stage != uuid.Nil {
			if want, in := wantPart[[2]uuid.UUID{r.team, r.stage}]; !in {
				t.Errorf("team %s must not be in part %s", r.team, r.stage)
			} else if math.Abs(r.partRating-want) > 1e-6 {
				t.Errorf("team %s part %s rating = %v, want %v", r.team, r.stage, r.partRating, want)
			}
		}
	}
	if len(seen) != len(counted) {
		t.Fatalf("counted teams in the read = %d, want %d (the hidden team stays out)", len(seen), len(counted))
	}
	for _, r := range got {
		if r.team == teams[7] {
			t.Fatal("the hidden team is not measured")
		}
	}
	// the part that has not started and the part of weight 0 are not in the read
	for _, r := range got {
		if r.stage == later || r.stage == three {
			t.Fatalf("part %s must not count", r.stage)
		}
	}
	// a question withdrawn so that nobody has points for it (0275, mode 2) gives no points in the part
	var voided uuid.UUID
	if err := db.Pool.QueryRow(context.Background(), `
SELECT s.event_challenge_id FROM event_solved_scores_at($1, $2, NULL) s
JOIN event_challenges ec ON ec.id = s.event_challenge_id JOIN event_exercises ee ON ee.id = ec.event_exercise_id
WHERE ee.stage_id = $3 AND s.solve ORDER BY s.event_challenge_id LIMIT 1`, f.event, cutoff, one).Scan(&voided); err != nil {
		t.Fatal(err)
	}
	sumOne := func() (sum int64) {
		for _, r := range ratingRead(t, db, f.event, cutoff) {
			if r.stage == one {
				sum += r.points
			}
		}
		return sum
	}
	before := sumOne()
	rtExec(t, db, `INSERT INTO event_question_corrections (id, event_id, event_challenge_id, kind, withdraw_mode, reason, created_by, created_at)
VALUES ($1, $2, $3, 2, 2, 'the answer leaked', $4, $5)`, uuid.Must(uuid.NewV7()), f.event, voided, f.user, anStart)
	if after := sumOne(); after >= before {
		t.Fatalf("a question withdrawn for everybody must take its points out of the part: before=%d after=%d", before, after)
	}
	// a weight is a whole number 0..100
	if _, err := db.Pool.Exec(context.Background(), `UPDATE event_stages SET rating_weight = 101 WHERE id = $1`, one); stPgCode(err) != "23514" {
		t.Fatalf("weight above 100 must be refused: %v", err)
	}
	// the best team of a part has exactly 100 (a part somebody solved in)
	best := 0.0
	for _, r := range got {
		if r.stage == one && r.partRating > best {
			best = r.partRating
		}
	}
	if math.Abs(best-100) > 1e-9 {
		t.Fatalf("the best of a part rates %v, want 100", best)
	}
}

// One read for a big event: 200 teams, 5 parts, 100 tasks each. The read is timed against the plain scoreboard read it sits
// beside; both go through the same scoring function.
func TestEventRatingReadSpeed(t *testing.T) {
	if testing.Short() {
		t.Skip("builds a big event")
	}
	db := testhelpers.SetupTestDB(t)
	f := anSeed(t, db, "ratingspeed")
	cutoff := stH(10)
	var parts []uuid.UUID
	for i := range 5 {
		parts = append(parts, stMustStage(t, db, f.event, fmt.Sprintf("Part %d", i), float64(i), float64(i)+1))
	}
	for i := range 199 {
		ctNewTeam(t, db, f, fmt.Sprintf("Team bulk %03d", i), false, true)
	}
	rnd := rand.New(rand.NewSource(1))
	for i, part := range parts {
		p := part
		for j := range 100 {
			ratingChallenge(t, db, f.event, fmt.Sprintf("Task %d-%d", i, j), int32(10+rnd.Intn(90)), &p)
		}
	}
	ratingBoards(t, db, f.event, 0.45, 3)

	timeIt := func(name string, fn func()) time.Duration {
		fn() // warm up
		start := time.Now()
		const runs = 5
		for range runs {
			fn()
		}
		took := time.Since(start) / runs
		t.Logf("%s: %v", name, took)
		return took
	}
	var cells []ratingCellRow
	rating := timeIt("overall rating (200 teams x 5 parts x 100 tasks)", func() { cells = ratingRead(t, db, f.event, cutoff) })
	board := timeIt("plain scoreboard", func() {
		if _, err := db.Queries.ListEventScoreboard(context.Background(), postgres.ListEventScoreboardParams{EventID: f.event, Cutoff: pgTime(cutoff)}); err != nil {
			t.Fatal(err)
		}
	})
	if len(cells) < 200*5 {
		t.Fatalf("cells = %d, want at least 1000", len(cells))
	}
	if rating > 4*board+time.Second {
		t.Errorf("the rating read (%v) is much slower than the scoreboard read (%v)", rating, board)
	}
}
