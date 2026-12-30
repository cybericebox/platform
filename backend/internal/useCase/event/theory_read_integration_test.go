package event_test

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	eventChallengeModel "github.com/cybericebox/platform/backend/internal/model/eventChallenge"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// A theory task is read and not credited: it is worth nothing, keeps a personal mark, holds nothing back and is not
// counted among the tasks of the event.
func TestTheoryTasksAreReadAndNotCounted(t *testing.T) {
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
	uc := event.NewEventUseCase(event.Dependencies{
		Repo: f.db.Queries, UoW: postgres.NewUnitOfWorker[event.IRepository](postgres.NewUoWFactory(f.db.Pool)),
		SignalPublishers: event.NewOutboxSignalPublisherFactory(time.Now),
	})
	f.shiftLifecycle(t, -time.Minute, time.Hour)
	require.ErrorIs(t, uc.MarkTheoryRead(ctx, f.eventID, captain, f.staticChallenge), eventChallengeModel.ErrEventChallengeNotFound.Err(), "a practice task takes no mark")
	before, err := f.db.Queries.GetEventContentStatistics(ctx, postgres.GetEventContentStatisticsParams{EventID: f.eventID, Hidden: []uuid.UUID{}})
	require.NoError(t, err)
	exec(`UPDATE team_challenges SET snapshot = '{"name":"Read me","kind":"theory","content":[]}', expected_flag = '' WHERE event_team_id = $1 AND event_challenge_id = $2`,
		f.blueID, f.staticChallenge)
	exec(`UPDATE event_challenges SET task_type = $2, points = 0 WHERE id = $1`, f.staticChallenge, eventChallengeModel.TaskTypeTheory)

	f.shiftLifecycle(t, time.Hour, 2*time.Hour)
	require.Error(t, uc.MarkTheoryRead(ctx, f.eventID, captain, f.staticChallenge), "before the start")
	f.shiftLifecycle(t, -time.Minute, time.Hour)
	require.NoError(t, uc.MarkTheoryRead(ctx, f.eventID, captain, f.staticChallenge))
	require.NoError(t, uc.MarkTheoryRead(ctx, f.eventID, captain, f.staticChallenge), "again")
	require.Error(t, uc.MarkTheoryRead(ctx, f.eventID, captain, f.infraOne), "a task that is not open")

	views, err := uc.ListOwnChallenges(ctx, f.eventID, captain)
	require.NoError(t, err)
	found := false
	for _, view := range views {
		if view.EventChallengeID == f.staticChallenge {
			found = true
			require.True(t, view.Read)
			require.Zero(t, view.Points)
		} else {
			require.False(t, view.Read)
		}
	}
	require.True(t, found)

	after, err := f.db.Queries.GetEventContentStatistics(ctx, postgres.GetEventContentStatisticsParams{EventID: f.eventID, Hidden: []uuid.UUID{}})
	require.NoError(t, err)
	require.Equal(t, before.ChallengeCount-1, after.ChallengeCount)
	var finished bool
	require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT event_exercise_finished($1, event_exercise_id) FROM event_challenges WHERE id = $2`, f.blueID, f.staticChallenge).Scan(&finished))
	var others int
	require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT count(*) FROM event_challenges ec WHERE ec.published AND ec.task_type <> 6
		AND ec.event_exercise_id = (SELECT event_exercise_id FROM event_challenges WHERE id = $1)`, f.staticChallenge).Scan(&others))
	require.Equal(t, others == 0, finished, "theory alone holds nothing back")
}
