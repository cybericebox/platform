package event_test

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	challengeAttemptModel "github.com/cybericebox/platform/backend/internal/model/challengeAttempt"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// The sorted attempts log pages through rows with equal keys without repeating or losing one, in every column and
// direction, and a cursor of another order is refused.
func TestSolutionAttemptsSortedPagesRowsWithEqualKeys(t *testing.T) {
	f := newStandFixture(t)
	ctx := context.Background()
	f.pass(t)
	at := time.Now().UTC().Truncate(time.Second)
	var all []uuid.UUID
	for i := range 12 {
		team := []uuid.UUID{f.blueID, f.redID}[i%2]
		var teamChallenge, captain uuid.UUID
		require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT id FROM team_challenges WHERE event_team_id = $1 AND event_challenge_id = $2`, team, f.staticChallenge).Scan(&teamChallenge))
		require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT captain_id FROM event_teams WHERE id = $1`, team).Scan(&captain))
		id := uuid.Must(uuid.NewV7())
		all = append(all, id)
		// The time, the answer's result, the team and the task repeat: every column has rows with equal keys.
		_, err := f.db.Pool.Exec(ctx, `INSERT INTO challenge_attempts (id, event_id, event_team_id, team_challenge_id, user_id, answer, correct, received_at, created_at)
			VALUES ($1, $2, $3, $4, $5, 'x', $6, $7, $7)`, id, f.eventID, team, teamChallenge, captain, i%4 == 0, at.Add(time.Duration(i%3)*time.Second))
		require.NoError(t, err)
	}
	list := func(by string, desc bool, size int) []uuid.UUID {
		t.Helper()
		var out []uuid.UUID
		cursor := ""
		for range 20 {
			result, err := f.uc.ListSolutionAttempts(ctx, event.ListSolutionAttemptsFilter{EventID: f.eventID, PageSize: size, SortBy: by, SortDesc: desc, SortCursor: cursor})
			require.NoError(t, err)
			require.EqualValues(t, len(all), result.Total)
			for _, item := range result.Items {
				out = append(out, item.ID)
			}
			if result.NextSortCursor == "" {
				return out
			}
			cursor = result.NextSortCursor
		}
		t.Fatal("the pages never end")
		return nil
	}
	for _, by := range []string{"time", "team", "participant", "challenge", "result", "points"} {
		for _, desc := range []bool{false, true} {
			whole := list(by, desc, 100)
			require.ElementsMatch(t, all, whole, by)
			require.Equal(t, whole, list(by, desc, 5), "%s desc=%v: paged as the whole list", by, desc)
		}
	}
	// The order is the asked one: the newest-first list and time descending agree.
	plain, err := f.uc.ListSolutionAttempts(ctx, event.ListSolutionAttemptsFilter{EventID: f.eventID, PageSize: 100})
	require.NoError(t, err)
	newest := list("time", true, 100)
	for i, item := range plain.Items {
		require.Equal(t, item.ID, newest[i])
	}
	first, err := f.uc.ListSolutionAttempts(ctx, event.ListSolutionAttemptsFilter{EventID: f.eventID, PageSize: 2, SortBy: "team"})
	require.NoError(t, err)
	_, err = f.uc.ListSolutionAttempts(ctx, event.ListSolutionAttemptsFilter{EventID: f.eventID, PageSize: 2, SortBy: "time", SortCursor: first.NextSortCursor})
	require.ErrorIs(t, err, challengeAttemptModel.ErrAttemptCursorInvalid.Err())
}
