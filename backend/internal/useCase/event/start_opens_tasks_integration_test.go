package event_test

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// Static tasks of a team that forms by itself at the start are prepared before it and open at the start moment:
// the first board read from then on shows them, no stand pass in between. Nothing shows a second earlier.
func TestStaticTasksOpenAtTheStartItself(t *testing.T) {
	for name, byButton := range map[string]bool{"on schedule": false, "by the button": true} {
		t.Run(name, func(t *testing.T) {
			f := newStandFixture(t)
			ctx := context.Background()
			exec := func(query string, args ...any) {
				t.Helper()
				_, err := f.db.Pool.Exec(ctx, query, args...)
				require.NoError(t, err)
			}
			exec(`UPDATE events SET join_policy = 0 WHERE id = $1`, f.eventID)
			exec(`UPDATE event_teams SET formed_at = NULL, admitted_manually = true WHERE id = $1`, f.blueID)
			var captain uuid.UUID
			require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT captain_id FROM event_teams WHERE id = $1`, f.blueID).Scan(&captain))
			exec(`INSERT INTO event_participants (event_id, user_id, status, team_id, created_at)
				VALUES ($1, $2, 2, $3, now())`, f.eventID, captain, f.blueID)
			if byButton {
				// the planned moment is far ahead, so the press comes long before the lead the deploy counts from
				exec(`UPDATE events SET start_mode = 1, start_at = now() + interval '3 hours', finish_at = now() + interval '5 hours',
					withdraw_at = now() + interval '30 hours' WHERE id = $1`, f.eventID)
			}

			f.pass(t)
			require.EqualValues(t, 1, f.readiness(t, f.blueID, f.staticChallenge), "prepared ahead, not published")
			require.Zero(t, f.count(t, `SELECT count(*) FROM team_challenges WHERE event_team_id = $1 AND event_challenge_id = $2`, f.blueID, f.infraOne),
				"a task with a Lab waits for the team to form")

			startIn := func(d time.Duration) {
				t.Helper()
				pressed := "NULL"
				if byButton {
					pressed = "now()"
				}
				exec(`UPDATE events SET start_at = now() + make_interval(secs => $2), started_at = `+pressed+`, planned_start_at = `+pressed+` WHERE id = $1`, f.eventID, d.Seconds())
			}
			// A second before the start: no tasks, by the board and in the database.
			startIn(time.Second)
			board, err := f.uc.ListOwnBoard(ctx, f.eventID, captain)
			require.True(t, err != nil || len(board.Challenges) == 0, "board before the start = %+v, %v", board, err)
			require.EqualValues(t, 1, f.readiness(t, f.blueID, f.staticChallenge))

			startIn(-time.Millisecond)
			board, err = f.uc.ListOwnBoard(ctx, f.eventID, captain)
			require.NoError(t, err)
			require.Len(t, board.Challenges, 1, "the static task is there with no pass since the start")
			require.Equal(t, f.staticChallenge, board.Challenges[0].EventChallengeID)

			// A team admitted after the start gets its tasks with the next pass.
			exec(`UPDATE event_teams SET admitted_manually = true, formed_at = NULL WHERE id = $1`, f.smallID)
			f.pass(t)
			require.EqualValues(t, 2, f.readiness(t, f.smallID, f.staticChallenge))
		})
	}
}

// A team that lost its admission between the preparation and the start gets nothing published.
func TestPreparedTasksOfATeamNoLongerAdmittedStayClosed(t *testing.T) {
	f := newStandFixture(t)
	ctx := context.Background()
	_, err := f.db.Pool.Exec(ctx, `UPDATE events SET join_policy = 0 WHERE id = $1`, f.eventID)
	require.NoError(t, err)
	_, err = f.db.Pool.Exec(ctx, `UPDATE event_teams SET formed_at = NULL, admitted_manually = true WHERE id = $1`, f.blueID)
	require.NoError(t, err)
	f.pass(t)
	require.EqualValues(t, 1, f.readiness(t, f.blueID, f.staticChallenge))
	_, err = f.db.Pool.Exec(ctx, `UPDATE event_teams SET admitted_manually = false, admission_locked = false WHERE id = $1`, f.blueID)
	require.NoError(t, err)
	f.shiftLifecycle(t, -time.Minute, time.Hour)
	f.pass(t)
	require.EqualValues(t, 1, f.readiness(t, f.blueID, f.staticChallenge))
}

// A part started by the button long before its planned moment: its static tasks are prepared already, so the press
// opens them with no stand pass in between.
func TestStaticTasksOfAPartAreReadyBeforeItIsStarted(t *testing.T) {
	f := newStandFixture(t)
	f.uc.SetLifecycleControls(true)
	ctx := context.Background()
	exec := func(query string, args ...any) {
		t.Helper()
		_, err := f.db.Pool.Exec(ctx, query, args...)
		require.NoError(t, err)
	}
	var captain uuid.UUID
	require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT captain_id FROM event_teams WHERE id = $1`, f.blueID).Scan(&captain))
	exec(`INSERT INTO event_participants (event_id, user_id, status, team_id, created_at) VALUES ($1, $2, 2, $3, now())`, f.eventID, captain, f.blueID)
	f.shiftLifecycle(t, -time.Hour, 10*time.Hour)
	part := uuid.Must(uuid.NewV7())
	f.openingPart(t)
	exec(`INSERT INTO event_stages (id, event_id, name, opens_at, closes_at, start_mode, created_at, updated_at)
		VALUES ($1, $2, 'Final', now() + interval '5 hours', now() + interval '6 hours', 1, now(), now())`, part, f.eventID)
	exec(`UPDATE event_exercises SET stage_id = $2 WHERE id = (SELECT event_exercise_id FROM event_challenges WHERE id = $1)`, f.staticChallenge, part)

	f.pass(t)
	require.EqualValues(t, 2, f.readiness(t, f.blueID, f.staticChallenge), "prepared although the part is far ahead")
	board, err := f.uc.ListOwnBoard(ctx, f.eventID, captain)
	require.NoError(t, err)
	for _, challenge := range board.Challenges {
		require.NotEqual(t, f.staticChallenge, challenge.EventChallengeID, "a part not started shows nothing")
	}

	exec(`UPDATE event_stages SET planned_opens_at = opens_at, planned_closes_at = closes_at, started_at = now(),
		opens_at = now(), closes_at = now() + interval '1 hour' WHERE id = $1`, part)
	board, err = f.uc.ListOwnBoard(ctx, f.eventID, captain)
	require.NoError(t, err)
	var shown bool
	for _, challenge := range board.Challenges {
		shown = shown || challenge.EventChallengeID == f.staticChallenge
	}
	require.True(t, shown, "the part's task is there at its start: %+v", board.Challenges)
}

// Static tasks have their own lead of an hour, whatever the lead of the Labs: a team that joins a minute before the
// start still has its tasks by the start.
func TestStaticTasksArePreparedAnHourBeforeTheStart(t *testing.T) {
	f := newStandFixture(t)
	ctx := context.Background()
	_, err := f.db.Pool.Exec(ctx, `UPDATE events SET join_policy = 0 WHERE id = $1`, f.eventID)
	require.NoError(t, err)
	_, err = f.db.Pool.Exec(ctx, `UPDATE event_teams SET formed_at = NULL, admitted_manually = (id = $2) WHERE event_id = $1`, f.eventID, f.blueID)
	require.NoError(t, err)

	f.shiftLifecycle(t, event.StaticPrepareLead+time.Minute, 3*time.Hour)
	f.pass(t)
	require.Zero(t, f.count(t, `SELECT count(*) FROM team_challenges WHERE event_id = $1`, f.eventID), "too early")

	f.shiftLifecycle(t, event.StaticPrepareLead-time.Minute, 3*time.Hour)
	f.pass(t)
	require.EqualValues(t, 1, f.readiness(t, f.blueID, f.staticChallenge))
	require.Zero(t, f.count(t, `SELECT count(*) FROM lab_bindings WHERE event_id = $1`, f.eventID), "Labs keep their own lead")

	f.shiftLifecycle(t, time.Minute, 3*time.Hour)
	_, err = f.db.Pool.Exec(ctx, `UPDATE event_teams SET admitted_manually = true WHERE id = $1`, f.smallID)
	require.NoError(t, err)
	f.pass(t)
	require.EqualValues(t, 1, f.readiness(t, f.smallID, f.staticChallenge), "joined a minute before the start")
}
