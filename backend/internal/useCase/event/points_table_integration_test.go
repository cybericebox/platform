package event_test

import (
	"context"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	eventChallengeModel "github.com/cybericebox/platform/backend/internal/model/eventChallenge"
)

// A change of the table moves the tasks nobody valued by hand, and only a task answered by a flag scores dynamically.
func TestPointsTableAndScoringByKind(t *testing.T) {
	f := newStandFixture(t)
	ctx := context.Background()
	f.pass(t) // the teams get their copies
	exec := func(query string, args ...any) {
		t.Helper()
		_, err := f.db.Pool.Exec(ctx, query, args...)
		require.NoError(t, err)
	}
	points := func(id any) (value int32) {
		t.Helper()
		require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT points FROM event_challenges WHERE id = $1`, id).Scan(&value))
		return value
	}
	exec(`UPDATE event_challenges SET snapshot = jsonb_set(snapshot, '{difficulty}', '"hard"'), points = 100, points_manual = false`)
	exec(`UPDATE event_challenges SET points = 7, points_manual = true WHERE id = $1`, f.infraOne)
	_, err := f.db.Queries.ApplyEventPointsTable(ctx, postgres.ApplyEventPointsTableParams{EventID: f.eventID})
	require.NoError(t, err)
	require.EqualValues(t, 500, points(f.staticChallenge))
	require.EqualValues(t, 7, points(f.infraOne))

	// The team solves the task; the event scores by the number of solves down to a fifth of a task.
	exec(`UPDATE events SET scoring_mode = 1, dynamic_algorithm = 0, dynamic_min_percent = 20, dynamic_floor_at_percent = 1 WHERE id = $1`, f.eventID)
	exec(`INSERT INTO team_challenge_solves (team_challenge_id, solved_at) SELECT id, now() FROM team_challenges WHERE event_team_id = $1 AND event_challenge_id = $2`,
		f.blueID, f.staticChallenge)
	score := func() (value int32) {
		t.Helper()
		require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT points FROM event_solved_scores_at($1, NULL, NULL) WHERE solve`, f.eventID).Scan(&value))
		return value
	}
	require.EqualValues(t, 100, score(), "a flag: all of the population solved it, a fifth of its 500")
	exec(`UPDATE event_challenges SET task_type = $2, points = 0 WHERE id = $1`, f.staticChallenge, eventChallengeModel.TaskTypeText)
	var rows int
	require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT count(*) FROM event_solved_scores_at($1, NULL, NULL)`, f.eventID).Scan(&rows))
	require.Zero(t, rows, "a text answer is done, never scored")
	_, err = f.db.Queries.ApplyEventPointsTable(ctx, postgres.ApplyEventPointsTableParams{EventID: f.eventID})
	require.NoError(t, err, "the table leaves a task without a flag at nothing")
	require.Zero(t, points(f.staticChallenge))
}
