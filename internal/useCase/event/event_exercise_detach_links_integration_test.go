package event_test

import (
	"context"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"
)

// A detached big task that teams had attempted stays as evidence, but nothing waits for it any more: the links go in the
// same change, the journal keeps them, and the task that came after it is open.
func TestDetach_DropsTheLinksAndOpensTheTaskThatWaited(t *testing.T) {
	a := newAfterFixture(t).withActiveOther(t)
	ctx := context.Background()
	// The team has its own copy of the second task's question, so the board lists it.
	_, err := a.db.Pool.Exec(ctx, `INSERT INTO team_challenges
		SELECT (jsonb_populate_record(NULL::team_challenges, to_jsonb(tc) || jsonb_build_object('id', $3::text,
			'event_challenge_id', (SELECT id::text FROM event_challenges WHERE event_exercise_id = $2)))).*
		FROM team_challenges tc WHERE tc.event_challenge_id = $1 AND tc.event_team_id = $4`, a.staticChallenge, a.other, uuid.Must(uuid.NewV7()).String(), a.blueID)
	require.NoError(t, err)
	require.NoError(t, a.setAfter(a.other, a.main))
	reason := func() string {
		for _, task := range a.board(t).BigTasks {
			if task.ID == a.other {
				return string(task.Reason)
			}
		}
		return "not listed"
	}
	require.Equal(t, "dependency", reason())

	_, err = a.submit("ICE{wrong}")
	require.NoError(t, err)
	require.NoError(t, a.uc.DetachEventExercise(ctx, a.eventID, a.main, true, a.ownerID))

	require.NotEqual(t, "dependency", reason())
	var links, kept int
	require.NoError(t, a.db.Pool.QueryRow(ctx, "SELECT count(*) FROM event_exercise_after WHERE event_id = $1", a.eventID).Scan(&links))
	require.Zero(t, links)
	require.NoError(t, a.db.Pool.QueryRow(ctx, "SELECT count(*) FROM event_journal WHERE event_id = $1 AND action = 'tasks.detached' AND before->'event_exercise_id' ? $2",
		a.eventID, a.other.String()).Scan(&kept))
	require.Equal(t, 1, kept)
}
