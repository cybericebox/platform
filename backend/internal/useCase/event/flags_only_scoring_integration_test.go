package event_test

import (
	"context"
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	eventChallengeModel "github.com/cybericebox/platform/backend/internal/model/eventChallenge"
	eventConfigModel "github.com/cybericebox/platform/backend/internal/model/eventConfig"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// Only a task answered by a flag earns points and a place. Every surface of the results reads the one scoring function:
// a solved task of another kind shows nowhere in them, even with a hint bought in the balance mode.
func TestOnlyFlagTasksCountInTheResults(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	exec := func(query string, args ...any) {
		t.Helper()
		_, err := f.db.Pool.Exec(ctx, query, args...)
		require.NoError(t, err)
	}
	f.pass(t)
	f.shiftLifecycle(t, -time.Minute, time.Hour)
	uc := event.NewEventUseCase(event.Dependencies{
		Repo: f.db.Queries, UoW: postgres.NewUnitOfWorker[event.IRepository](postgres.NewUoWFactory(f.db.Pool)),
		SignalPublishers: event.NewOutboxSignalPublisherFactory(time.Now),
	})
	exec(`UPDATE event_configs SET scoreboard_visibility = $2, hint_charge_mode = $3 WHERE event_id = $1`, f.eventID,
		eventConfigModel.VisibilityPublic, eventConfigModel.HintChargeBalance)
	solve := func() {
		t.Helper()
		exec(`INSERT INTO team_challenge_solves (team_challenge_id, solved_at)
			SELECT id, now() FROM team_challenges WHERE event_team_id = $1 AND event_challenge_id = $2 ON CONFLICT DO NOTHING`, f.blueID, f.staticChallenge)
	}
	type standing struct {
		points, maximum int64
		solved, lines   int64
		ranked          bool
	}
	read := func() (out standing) {
		t.Helper()
		board, err := uc.ListScoreboard(ctx, f.eventID)
		require.NoError(t, err)
		for _, row := range board {
			if row.TeamID == f.blueID {
				out.points, out.solved, out.ranked = row.Points, row.Solved, row.LastSolveAt != nil
			}
		}
		manage, err := uc.GetManageResults(ctx, f.eventID)
		require.NoError(t, err)
		for _, row := range manage.Teams {
			if row.TeamID == f.blueID {
				require.Equal(t, out.points, row.Points, "the moderators' table agrees")
				require.Equal(t, out.solved, row.Solved)
				require.Len(t, row.Solves, int(out.solved))
			}
		}
		require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT count(*) FROM event_solved_scores_at($1, NULL, NULL)`, f.eventID).Scan(&out.lines))
		statistics, err := f.db.Queries.GetEventContentStatistics(ctx, postgres.GetEventContentStatisticsParams{EventID: f.eventID})
		require.NoError(t, err)
		out.maximum = statistics.PublishedMaxPoints
		return out
	}

	solve()
	flag := read()
	require.Positive(t, flag.points, "control: a flag counts")
	require.EqualValues(t, 1, flag.solved)

	exec(`UPDATE event_challenges SET task_type = $2, points = 0 WHERE id = $1`, f.staticChallenge, eventChallengeModel.TaskTypeText)
	// A hint paid before the rule (the row a later move of the task's kind could leave) takes nothing either.
	exec(`INSERT INTO team_challenge_hint_unlocks (team_challenge_id, hint_id, event_id, event_team_id, event_challenge_id, unlocked_at, cost)
		SELECT id, gen_random_uuid(), event_id, event_team_id, event_challenge_id, now(), 30 FROM team_challenges WHERE event_team_id = $1 AND event_challenge_id = $2`,
		f.blueID, f.staticChallenge)
	text := read()
	require.Zero(t, text.points)
	require.Zero(t, text.solved)
	require.Zero(t, text.lines, "the scoring function says nothing of the task")
	require.False(t, text.ranked, "it gives no place among equals")
	require.Less(t, text.maximum, flag.maximum, "it is not part of the most an event can give")
}
