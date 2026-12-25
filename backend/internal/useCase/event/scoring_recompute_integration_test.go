package event_test

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// Points are computed from the solves when they are read: whatever the scoring is changed to in a running event, the
// results are those of an event that had it from the beginning. Changing it back gives back the first numbers.
func TestScoringMayChangeInARunningEvent(t *testing.T) {
	f := newStandFixture(t)
	ctx := context.Background()
	exec := func(query string, args ...any) {
		t.Helper()
		_, err := f.db.Pool.Exec(ctx, query, args...)
		require.NoError(t, err)
	}
	f.pass(t)
	f.shiftLifecycle(t, -2*time.Hour, 2*time.Hour)
	// Blue solved a quarter of the way into the event, red (the other teams) at three quarters.
	start := time.Now().Add(-2 * time.Hour)
	exec(`UPDATE event_challenges SET snapshot = jsonb_set(snapshot, '{difficulty}', '"hard"'), points = 500, points_manual = false, task_type = 0 WHERE id = $1`, f.staticChallenge)
	exec(`INSERT INTO team_challenge_solves (team_challenge_id, solved_at)
SELECT id, CASE WHEN event_team_id = $2 THEN $3::timestamptz ELSE $4::timestamptz END FROM team_challenges WHERE event_challenge_id = $1`,
		f.staticChallenge, f.blueID, start.Add(time.Hour), start.Add(90*time.Minute))
	exec(`UPDATE events SET scoring_mode = 0, dynamic_algorithm = 0, dynamic_min_percent = 20, dynamic_floor_at_percent = 100 WHERE id = $1`, f.eventID)
	read := func(cutoff pgtype.Timestamptz) map[uuid.UUID]int64 {
		t.Helper()
		rows, err := f.db.Queries.ListEventScoreboard(ctx, postgres.ListEventScoreboardParams{EventID: f.eventID, Cutoff: cutoff})
		require.NoError(t, err)
		out := map[uuid.UUID]int64{}
		for _, row := range rows {
			out[row.TeamID] = row.Points
		}
		return out
	}
	live := func() map[uuid.UUID]int64 { return read(pgtype.Timestamptz{}) }
	static := live()
	require.EqualValues(t, 500, static[f.blueID])

	for _, mode := range []int{1, 2, 3} {
		exec(`UPDATE events SET scoring_mode = $2 WHERE id = $1`, f.eventID, mode)
		changed := live()
		require.Less(t, changed[f.blueID], int64(500), "mode %d", mode)
		if mode == 3 {
			// A quarter of the four hours: smoothstep of 0.25 takes 5/32 of the 400 points between 500 and its fifth.
			require.InDelta(t, 437, changed[f.blueID], 1)
			// A finish by hand does not shorten the decay.
			exec(`UPDATE events SET manual_finished_at = now() WHERE id = $1`, f.eventID)
			require.Equal(t, changed, live())
			exec(`UPDATE events SET manual_finished_at = NULL WHERE id = $1`, f.eventID)
		}
		exec(`UPDATE events SET scoring_mode = 0 WHERE id = $1`, f.eventID)
		require.Equal(t, static, live(), "back from mode %d", mode)
		exec(`UPDATE events SET scoring_mode = $2 WHERE id = $1`, f.eventID, mode)
		require.Equal(t, changed, live(), "mode %d again", mode)
		exec(`UPDATE events SET scoring_mode = 0 WHERE id = $1`, f.eventID)
	}

	// The frozen table is the moment of the freeze: only blue had solved by then, under any scoring.
	freeze := pgtype.Timestamptz{Time: start.Add(75 * time.Minute), Valid: true}
	require.EqualValues(t, 500, read(freeze)[f.blueID])
	for team, points := range read(freeze) {
		if team != f.blueID {
			require.Zero(t, points)
		}
	}

	// The table moves the tasks nobody valued by hand, solves and all; a value set by hand stays.
	exec(`UPDATE events SET points_by_difficulty = jsonb_set(points_by_difficulty, '{hard}', '700') WHERE id = $1`, f.eventID)
	_, err := f.db.Queries.ApplyEventPointsTable(ctx, postgres.ApplyEventPointsTableParams{EventID: f.eventID})
	require.NoError(t, err)
	require.EqualValues(t, 700, live()[f.blueID])
	exec(`UPDATE event_challenges SET points = 300, points_manual = true WHERE id = $1`, f.staticChallenge)
	_, err = f.db.Queries.ApplyEventPointsTable(ctx, postgres.ApplyEventPointsTableParams{EventID: f.eventID})
	require.NoError(t, err)
	require.EqualValues(t, 300, live()[f.blueID])

	// A hidden team reads its own results; the penalty of a hint in the balance mode is no solve.
	var captain uuid.UUID
	require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT captain_id FROM event_teams WHERE id = $1`, f.blueID).Scan(&captain))
	exec(`INSERT INTO event_participants (event_id, user_id, status, team_id, created_at) VALUES ($1, $2, 2, $3, now())`, f.eventID, captain, f.blueID)
	exec(`UPDATE event_teams SET hidden = true WHERE id = $1`, f.blueID)
	exec(`UPDATE event_configs SET hint_charge_mode = 1 WHERE event_id = $1`, f.eventID)
	exec(`INSERT INTO team_challenge_hint_unlocks (team_challenge_id, hint_id, event_id, event_team_id, event_challenge_id, unlocked_by, unlocked_at, cost)
SELECT id, gen_random_uuid(), event_id, event_team_id, event_challenge_id, $3, now(), 25 FROM team_challenges WHERE event_team_id = $1 AND event_challenge_id = $2`,
		f.blueID, f.staticChallenge, captain)
	uc := event.NewEventUseCase(event.Dependencies{
		Repo: f.db.Queries, UoW: postgres.NewUnitOfWorker[event.IRepository](postgres.NewUoWFactory(f.db.Pool)),
		SignalPublishers: event.NewOutboxSignalPublisherFactory(time.Now),
	})
	own, err := uc.GetOwnResults(ctx, f.eventID, captain)
	require.NoError(t, err)
	require.EqualValues(t, 1, own.Entry.Solved)
	require.EqualValues(t, 275, own.Entry.Points)
}
