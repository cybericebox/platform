package event_test

import (
	"context"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// The rule of the signals of a participant: a stamp moves only when what this reader is shown may have moved, so that
// its timing tells nothing of hidden tasks, of other teams' own work or of solves made under a freeze.
func TestViewerStampsTellNothingByTheirTiming(t *testing.T) {
	f := newStandFixture(t)
	ctx := context.Background()
	exec := func(sql string, args ...any) {
		t.Helper()
		_, err := f.db.Pool.Exec(ctx, sql, args...)
		require.NoError(t, err)
	}
	assign := func(team, challenge uuid.UUID) uuid.UUID {
		id := uuid.Must(uuid.NewV7())
		exec(`INSERT INTO team_challenges(id, event_id, event_team_id, event_challenge_id, variant_index, snapshot, expected_flag, readiness, created_at, content_updated_at)
			VALUES($1, $2, $3, $4, 0, '{}', 'x', 2, now(), now())`, id, f.eventID, team, challenge)
		return id
	}
	solve := func(id uuid.UUID) {
		exec(`INSERT INTO team_challenge_solves(team_challenge_id, solved_at) VALUES($1, clock_timestamp())`, id)
	}
	// Two published tasks for both teams and a hidden one.
	second := f.attach(t, false)
	hidden := f.attach(t, false)
	exec(`UPDATE event_challenges SET published = false WHERE id = $1`, hidden)
	blueTask, redTask := assign(f.blueID, f.staticChallenge), assign(f.redID, f.staticChallenge)
	_, redSecond := assign(f.blueID, second), assign(f.redID, second)
	blueHidden := assign(f.blueID, hidden)

	read := func() (blue, red event.ViewerStamps) {
		t.Helper()
		stamps, err := f.uc.ViewerStampsOf(ctx, f.eventID, []uuid.UUID{f.blueID, f.redID})
		require.NoError(t, err)
		require.Len(t, stamps, 2)
		return stamps[f.blueID], stamps[f.redID]
	}
	join := func() map[uuid.UUID]event.ViewerStamps {
		t.Helper()
		stamps, err := f.uc.JoinStampsOf(ctx, f.eventID, []uuid.UUID{f.ownerID})
		require.NoError(t, err)
		return stamps
	}
	outside := join()
	exec(`INSERT INTO event_participants(event_id, user_id, status, created_at) VALUES($1, $2, 1, now())`, f.eventID, f.ownerID)
	require.NotEqual(t, outside[f.ownerID], join()[f.ownerID], "an application is told to its own user")

	blue, red := read()
	again, _ := read()
	require.Equal(t, blue, again, "nothing changed")

	// A hidden task: edited, its copy of a team prepared and solved by the moderators' hand: nobody is told.
	exec(`UPDATE event_challenges SET points = 500, snapshot = '{"name":"x"}' WHERE id = $1`, hidden)
	exec(`UPDATE team_challenges SET content_updated_at = now() + interval '1 second', readiness = 1 WHERE id = $1`, blueHidden)
	nextBlue, nextRed := read()
	require.Equal(t, blue, nextBlue, "a hidden task")
	require.Equal(t, red, nextRed, "a hidden task")

	// Another team's own work: its attempts and hints are its own.
	exec(`INSERT INTO team_challenge_hint_unlocks(team_challenge_id, hint_id, event_id, event_team_id, event_challenge_id, unlocked_by, unlocked_at, cost)
		VALUES($1, gen_random_uuid(), $2, $3, $4, $5, now(), 0)`, redTask, f.eventID, f.redID, f.staticChallenge, f.ownerID)
	nextBlue, nextRed = read()
	require.Equal(t, blue, nextBlue, "another team's hint")
	require.NotEqual(t, red.Team, nextRed.Team, "the own hint")
	red = nextRed

	// Another team's solve moves the results, never the own team.
	solve(redTask)
	nextBlue, nextRed = read()
	require.Equal(t, blue.Team, nextBlue.Team)
	require.Equal(t, blue.Board, nextBlue.Board)
	require.NotEqual(t, blue.Results, nextBlue.Results)
	require.NotEqual(t, red.Team, nextRed.Team)
	blue = nextBlue

	// The own solve.
	solve(blueTask)
	nextBlue, _ = read()
	require.NotEqual(t, blue.Team, nextBlue.Team)
	blue = nextBlue

	// The board: a published task changed.
	exec(`UPDATE event_challenges SET points = 200 WHERE id = $1`, second)
	nextBlue, _ = read()
	require.NotEqual(t, blue.Board, nextBlue.Board)
	blue = nextBlue

	// Under a freeze the others' solves move nothing of this reader.
	exec(`UPDATE event_configs SET results_freeze_enabled = true, results_freeze_minutes = 180 WHERE event_id = $1`, f.eventID)
	blue, red = read()
	exec(`UPDATE event_configs SET results_freeze_minutes = results_freeze_minutes WHERE event_id = $1`, f.eventID)
	solve(redSecond)
	nextBlue, nextRed = read()
	require.Equal(t, blue, nextBlue, "a solve after the freeze")
	require.NotEqual(t, red.Team, nextRed.Team, "the own solve still tells its team")

	// A team nobody is shown (hidden) moves no results.
	exec(`UPDATE event_configs SET results_freeze_enabled = false WHERE event_id = $1`, f.eventID)
	exec(`UPDATE event_teams SET hidden = true WHERE id = $1`, f.redID)
	blue, _ = read()
	exec(`DELETE FROM team_challenge_solves WHERE team_challenge_id = $1`, redSecond)
	nextBlue, _ = read()
	require.Equal(t, blue, nextBlue, "a hidden team")
}
