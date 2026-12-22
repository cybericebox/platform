package event_test

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/backend/internal/delivery/repository/postgres"
	eventChallengeModel "github.com/cybericebox/backend/internal/model/eventChallenge"
	exerciseModel "github.com/cybericebox/backend/internal/model/exercise"
	"github.com/cybericebox/backend/internal/useCase/event"
)

// With partial points on, the best partly right answer counts: points and the time of reaching them, never a solve.
func TestPartialPointsAreCountedButNotSolved(t *testing.T) {
	f := newStandFixture(t)
	ctx := context.Background()
	exec := func(query string, args ...any) {
		t.Helper()
		_, err := f.db.Pool.Exec(ctx, query, args...)
		require.NoError(t, err)
	}
	var captain uuid.UUID
	require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT captain_id FROM event_teams WHERE id = $1`, f.blueID).Scan(&captain))
	exec(`INSERT INTO event_participants (event_id, user_id, status, team_id, created_at) VALUES ($1, $2, 2, $3, now())`, f.eventID, captain, f.blueID)
	f.pass(t)
	f.shiftLifecycle(t, -time.Minute, time.Hour)

	first, second, wrong, other := uuid.Must(uuid.NewV4()), uuid.Must(uuid.NewV4()), uuid.Must(uuid.NewV4()), uuid.Must(uuid.NewV4())
	task := exerciseModel.Task{Name: "Pick", Difficulty: exerciseModel.DifficultyEasy, Check: exerciseModel.Check{Answer: &exerciseModel.AnswerCheck{
		Type: exerciseModel.AnswerTypeMany, Options: []exerciseModel.AnswerOption{
			{ID: first, Text: "ARP", Correct: true}, {ID: second, Text: "DNS", Correct: true}, {ID: wrong, Text: "FTP"}, {ID: other, Text: "SSH"}},
	}}}
	snapshot, err := eventChallengeModel.SnapshotForTask(task)
	require.NoError(t, err)
	key, err := eventChallengeModel.AnswerKeyFor(task)
	require.NoError(t, err)
	exec(`UPDATE team_challenges SET snapshot = $3, answer_key = $4, expected_flag = '' WHERE event_team_id = $1 AND event_challenge_id = $2`,
		f.blueID, f.staticChallenge, snapshot, key)
	exec(`UPDATE event_challenges SET task_type = $2, points = 200 WHERE id = $1`, f.staticChallenge, eventChallengeModel.TaskTypeMany)
	exec(`UPDATE events SET scoring_mode = 0 WHERE id = $1`, f.eventID)
	exec(`UPDATE event_configs SET max_choice_attempts = NULL WHERE event_id = $1`, f.eventID)
	uc := event.NewEventUseCase(event.Dependencies{
		Repo: f.db.Queries, UoW: postgres.NewUnitOfWorker[event.IRepository](postgres.NewUoWFactory(f.db.Pool)),
		SignalPublishers: event.NewOutboxSignalPublisherFactory(time.Now),
	})
	submit := func(ids ...uuid.UUID) event.SubmitChallengeResult {
		t.Helper()
		result, err := uc.SubmitChallenge(ctx, f.eventID, captain, f.staticChallenge, event.SubmitChallengeInput{
			Choice: eventChallengeModel.Choice{Options: ids}, IdempotencyKey: uuid.Must(uuid.NewV7()), ReceivedAt: time.Now(),
		})
		require.NoError(t, err)
		return result
	}
	row := func() postgres.ListEventScoreboardRow {
		t.Helper()
		rows, err := f.db.Queries.ListEventScoreboard(ctx, postgres.ListEventScoreboardParams{EventID: f.eventID})
		require.NoError(t, err)
		for _, r := range rows {
			if r.TeamID == f.blueID {
				return r
			}
		}
		t.Fatal("the team is not in the results")
		return postgres.ListEventScoreboardRow{}
	}

	// Off: a partly right answer gives nothing.
	require.False(t, submit(first).Correct)
	require.Zero(t, row().Points)

	// On: the stored credit counts from the answer itself; one of two right is a half.
	exec(`UPDATE event_configs SET partial_points = true WHERE event_id = $1`, f.eventID)
	require.False(t, submit(first).Correct)
	half := row()
	require.EqualValues(t, 100, half.Points)
	require.Zero(t, half.Solved)

	// A worse answer and marking everything keep the best one and its time.
	submit(first, wrong)
	submit(first, second, wrong, other)
	require.Equal(t, half, row())

	views, err := uc.ListOwnChallenges(ctx, f.eventID, captain)
	require.NoError(t, err)
	found := false
	for _, v := range views {
		if v.EventChallengeID == f.staticChallenge {
			found = true
			require.NotNil(t, v.PartialPoints)
			require.EqualValues(t, 100, *v.PartialPoints)
			require.Nil(t, v.AwardedPoints)
			require.Nil(t, v.SolvedBy)
		}
	}
	require.True(t, found)
	stats, err := uc.GetOwnResults(ctx, f.eventID, captain)
	require.NoError(t, err)
	require.Zero(t, stats.Entry.Solved)
	require.Len(t, stats.Timeline, 1)
	require.True(t, stats.Timeline[0].Partial)

	// A freeze before the answer does not see it.
	rows, err := f.db.Queries.ListEventScoreTimeline(ctx, postgres.ListEventScoreTimelineParams{EventID: f.eventID, Cutoff: pgtype.Timestamptz{Time: time.Now().Add(-time.Hour), Valid: true}})
	require.NoError(t, err)
	require.Empty(t, rows)

	// The full answer solves the question: the whole value, once.
	require.True(t, submit(first, second).Correct)
	full := row()
	require.EqualValues(t, 200, full.Points)
	require.EqualValues(t, 1, full.Solved)
}
