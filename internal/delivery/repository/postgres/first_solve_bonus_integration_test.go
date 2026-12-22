package postgres_test

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/backend/internal/delivery/repository/postgres"
	"github.com/cybericebox/backend/internal/testhelpers"
)

// fsRow is one scored row of a team.
type fsRow struct{ points, bonus int32 }

type fsFixture struct {
	db    *testhelpers.TestDB
	f     anFixture
	teams []ctTeam
}

// fsSeed: a static task worth 200, six teams with a member, the bonus 10 / 5 / 3 percent.
func fsSeed(t *testing.T) fsFixture {
	t.Helper()
	db := testhelpers.SetupTestDB(t)
	f := anSeed(t, db, "firstsolves")
	rtExec(t, db, `UPDATE event_challenges SET points = 200, published = true WHERE id = $1`, f.challenge)
	rtExec(t, db, `UPDATE events SET scoring_mode = 0, static_points = 200, first_solve_bonus_1 = 10, first_solve_bonus_2 = 5, first_solve_bonus_3 = 3 WHERE id = $1`, f.event)
	x := fsFixture{db: db, f: f}
	for _, name := range []string{"Alpha", "Bravo", "Charlie", "Delta"} {
		x.teams = append(x.teams, ctNewTeam(t, db, f, name, false, true))
	}
	x.teams = append(x.teams, ctNewTeam(t, db, f, "Hidden one", true, true))
	return x
}

func (x fsFixture) solve(t *testing.T, board uuid.UUID, at time.Time) {
	t.Helper()
	rtExec(t, x.db, `INSERT INTO team_challenge_solves (team_challenge_id, solved_at) VALUES ($1, $2)`, board, at)
}

func (x fsFixture) rows(t *testing.T, cutoff, own any) map[uuid.UUID]fsRow {
	t.Helper()
	rows, err := x.db.Pool.Query(context.Background(), `SELECT event_team_id, sum(points)::int, sum(bonus)::int FROM event_solved_scores_at($1, $2, $3) GROUP BY 1`, x.f.event, cutoff, own)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	out := map[uuid.UUID]fsRow{}
	for rows.Next() {
		var team uuid.UUID
		var row fsRow
		if err = rows.Scan(&team, &row.points, &row.bonus); err != nil {
			t.Fatal(err)
		}
		out[team] = row
	}
	return out
}

func (x fsFixture) expect(t *testing.T, got map[uuid.UUID]fsRow, want map[int]fsRow) {
	t.Helper()
	if len(got) != len(want) {
		t.Errorf("teams with points: %d, want %d (%v)", len(got), len(want), got)
	}
	for i, row := range want {
		if got[x.teams[i].id] != row {
			t.Errorf("team %d: %+v, want %+v", i, got[x.teams[i].id], row)
		}
	}
}

// The first three teams of the results take 10, 5 and 3 percent of the task on top of its points, in the order of the
// accepted solves; a hidden team takes no place; a rejected solve moves the others up; a tie goes by the id of the board.
func TestFirstSolveBonus(t *testing.T) {
	x := fsSeed(t)
	x.solve(t, x.teams[4].board, anStart.Add(5*time.Minute)) // hidden, before everybody
	x.solve(t, x.teams[0].board, anStart.Add(10*time.Minute))
	x.solve(t, x.teams[1].board, anStart.Add(20*time.Minute))
	x.solve(t, x.teams[2].board, anStart.Add(30*time.Minute))
	x.solve(t, x.teams[3].board, anStart.Add(40*time.Minute))
	all := map[int]fsRow{0: {220, 20}, 1: {210, 10}, 2: {206, 6}, 3: {200, 0}, 4: {200, 0}}
	x.expect(t, x.rows(t, nil, nil), all)

	t.Run("a freeze counts the places of what is seen", func(t *testing.T) {
		cut := anStart.Add(15 * time.Minute)
		x.expect(t, x.rows(t, cut, nil), map[int]fsRow{0: {220, 20}, 4: {200, 0}})
		x.expect(t, x.rows(t, cut, x.teams[2].id), map[int]fsRow{0: {220, 20}, 2: {210, 10}, 4: {200, 0}})
	})

	t.Run("hints are taken from the points, not from the bonus", func(t *testing.T) {
		setHintChargeMode(t, x.db, x.f.event, 0)
		rtExec(t, x.db, `INSERT INTO team_challenge_hint_unlocks (team_challenge_id, hint_id, event_id, event_team_id, event_challenge_id, unlocked_by, unlocked_at, cost)
VALUES ($1, gen_random_uuid(), $2, $3, $4, $5, $6, 250)`, x.teams[0].board, x.f.event, x.teams[0].id, x.f.challenge, x.teams[0].user, anStart)
		if got := x.rows(t, nil, nil)[x.teams[0].id]; got != (fsRow{20, 20}) {
			t.Errorf("after a hint over the whole reward: %+v", got)
		}
		rtExec(t, x.db, `DELETE FROM team_challenge_hint_unlocks WHERE team_challenge_id = $1`, x.teams[0].board)
	})

	t.Run("every table has the same sum", func(t *testing.T) {
		ctx := context.Background()
		want := x.rows(t, nil, nil)
		board, err := x.db.Queries.ListEventScoreboard(ctx, postgres.ListEventScoreboardParams{EventID: x.f.event})
		if err != nil {
			t.Fatal(err)
		}
		for _, row := range board {
			if int32(row.Points) != want[row.TeamID].points {
				t.Errorf("scoreboard %s: %d, want %d", row.TeamName, row.Points, want[row.TeamID].points)
			}
		}
		manage, err := x.db.Queries.ListManageScoreboard(ctx, x.f.event)
		if err != nil {
			t.Fatal(err)
		}
		for _, row := range manage {
			if int32(row.Points) != want[row.TeamID].points {
				t.Errorf("staff table %s: %d, want %d", row.PublicName, row.Points, want[row.TeamID].points)
			}
		}
		awards, err := x.db.Queries.ListTeamSolveAwards(ctx, x.teams[1].id)
		if err != nil {
			t.Fatal(err)
		}
		for _, award := range awards {
			if award.AwardedPoints != 210 || award.FirstSolveBonus != 10 {
				t.Errorf("own task: %d with a bonus of %d", award.AwardedPoints, award.FirstSolveBonus)
			}
		}
	})

	t.Run("the top of the published tasks holds the first place bonus", func(t *testing.T) {
		statistics, err := x.db.Queries.GetEventContentStatistics(context.Background(), postgres.GetEventContentStatisticsParams{EventID: x.f.event})
		if err != nil {
			t.Fatal(err)
		}
		if statistics.PublishedMaxPoints != 220 {
			t.Errorf("max points: %d, want 220", statistics.PublishedMaxPoints)
		}
	})

	t.Run("a withdrawn question keeps its points, the bonus not added twice", func(t *testing.T) {
		id := uuid.Must(uuid.NewV7())
		rtExec(t, x.db, `INSERT INTO event_question_corrections (id, event_id, event_challenge_id, kind, withdraw_mode, reason, created_by, created_at)
VALUES ($1, $2, $3, 2, 1, 'test', $4, $5)`, id, x.f.event, x.f.challenge, x.f.user, anStart)
		rtExec(t, x.db, `INSERT INTO event_correction_frozen_points (correction_id, team_challenge_id, points)
SELECT $1, score.team_challenge_id, score.points FROM event_solved_scores_at($2, NULL, NULL) score WHERE score.solve`, id, x.f.event)
		x.expect(t, x.rows(t, nil, nil), all)
		rtExec(t, x.db, `DELETE FROM event_correction_frozen_points WHERE correction_id = $1`, id)
		rtExec(t, x.db, `DELETE FROM event_question_corrections WHERE id = $1`, id)
	})

	t.Run("a rejected solve moves the places", func(t *testing.T) {
		rtExec(t, x.db, `DELETE FROM team_challenge_solves WHERE team_challenge_id = $1`, x.teams[0].board)
		x.expect(t, x.rows(t, nil, nil), map[int]fsRow{1: {220, 20}, 2: {210, 10}, 3: {206, 6}, 4: {200, 0}})
		x.solve(t, x.teams[0].board, anStart.Add(10*time.Minute))
		x.expect(t, x.rows(t, nil, nil), all)
	})

	t.Run("a tie goes by the board id", func(t *testing.T) {
		rtExec(t, x.db, `UPDATE team_challenge_solves SET solved_at = $1`, anStart.Add(10*time.Minute))
		got := x.rows(t, nil, nil)
		// The boards were made in the order a, b, c, d and their ids grow with it.
		x.expect(t, got, all)
	})
}

// Where the bonus applies: static scoring and scoring by the number of solves, flag answers only.
func TestFirstSolveBonusModes(t *testing.T) {
	x := fsSeed(t)
	x.solve(t, x.teams[0].board, anStart.Add(10*time.Minute))
	got := func() fsRow { return x.rows(t, nil, nil)[x.teams[0].id] }
	dynamic := func(mode int) {
		// The maximum of a task under the event profile is its own value.
		rtExec(t, x.db, `UPDATE event_challenges SET points = 500 WHERE id = $1`, x.f.challenge)
		rtExec(t, x.db, `UPDATE events SET scoring_mode = $2, dynamic_min_points = 100, dynamic_max_points = 500, dynamic_floor_at_percent = 100 WHERE id = $1`, x.f.event, mode)
	}

	dynamic(1)
	if row := got(); row.bonus != 50 {
		t.Errorf("by the number of solves the bonus is a percent of the maximum: %+v", row)
	}
	for _, mode := range []int{2, 3} {
		dynamic(mode)
		if row := got(); row.bonus != 0 {
			t.Errorf("mode %d rewards the early solve already: %+v", mode, row)
		}
	}
	// A task with its own static scoring in an event by order: not offered, not applied.
	dynamic(2)
	rtExec(t, x.db, `UPDATE event_challenges SET scoring_mode = 0 WHERE id = $1`, x.f.challenge)
	if row := got(); row.bonus != 0 {
		t.Errorf("an event by order has no bonus: %+v", row)
	}
	// A task with its own scoring in a static event follows the event bonus by its own maximum.
	rtExec(t, x.db, `UPDATE events SET scoring_mode = 0 WHERE id = $1`, x.f.event)
	rtExec(t, x.db, `UPDATE event_challenges SET scoring_mode = 1, dynamic_algorithm = 0, dynamic_min_points = 100, dynamic_max_points = 400, dynamic_floor_at_percent = 100 WHERE id = $1`, x.f.challenge)
	if row := got(); row.bonus != 40 {
		t.Errorf("own scoring by the number of solves: %+v", row)
	}
	for _, snapshot := range []string{`{"answer":{"type":"text"}}`, `{"answer":{"type":"text","reviewed":true}}`} {
		rtExec(t, x.db, `UPDATE team_challenges SET snapshot = $2 WHERE id = $1`, x.teams[0].board, snapshot)
		if row := got(); row.bonus != 0 {
			t.Errorf("%s is not a flag: %+v", snapshot, row)
		}
	}
	rtExec(t, x.db, `UPDATE team_challenges SET snapshot = '{"answer":{"type":"flag"}}' WHERE id = $1`, x.teams[0].board)
	rtExec(t, x.db, `UPDATE events SET first_solve_bonus_1 = 0, first_solve_bonus_2 = 0, first_solve_bonus_3 = 0 WHERE id = $1`, x.f.event)
	if row := got(); row.bonus != 0 {
		t.Errorf("all zero is off: %+v", row)
	}
}
