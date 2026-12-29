package event_test

import (
	"context"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// The log of the hint unlocks reaches every row page by page: none twice, none lost, also with equal sort keys.
func TestHintUnlockPages(t *testing.T) {
	f := newFairPlayFixture(t)
	ctx := context.Background()
	tag, err := f.db.Pool.Exec(ctx, `INSERT INTO team_challenge_hint_unlocks (team_challenge_id, hint_id, event_id, event_team_id, event_challenge_id, unlocked_at, cost)
SELECT tc.id, h, tc_team.event_id, tc.event_team_id, tc.event_challenge_id, TIMESTAMPTZ '2026-01-01 10:00:00+00', 5
FROM team_challenges tc JOIN event_teams tc_team ON tc_team.id = tc.event_team_id
CROSS JOIN (VALUES (gen_random_uuid()), (gen_random_uuid())) hints(h)
WHERE tc_team.event_id = $1`, f.eventID)
	require.NoError(t, err)
	want := int(tag.RowsAffected())
	require.GreaterOrEqual(t, want, 4)

	for _, sort := range []string{"time", "team", "task", "hint", "openedBy", "cost"} {
		for _, ascending := range []bool{true, false} {
			seen, cursor := map[string]bool{}, ""
			for pages := 0; pages <= want; pages++ {
				items, next, total, listErr := f.uc.ListHintUnlocksPage(ctx, f.eventID, event.HintUnlockQuery{SortBy: sort, Ascending: ascending, PageSize: 3, Cursor: cursor})
				require.NoError(t, listErr, sort)
				require.EqualValues(t, want, total, sort)
				for _, item := range items {
					key := item.TeamID.String() + item.EventChallengeID.String() + item.HintID.String()
					require.False(t, seen[key], sort)
					seen[key] = true
				}
				if cursor = next; cursor == "" {
					break
				}
			}
			require.Len(t, seen, want, sort)
		}
	}
	all, _, _, err := f.uc.ListHintUnlocksPage(ctx, f.eventID, event.HintUnlockQuery{PageSize: 200})
	require.NoError(t, err)
	items, _, total, err := f.uc.ListHintUnlocksPage(ctx, f.eventID, event.HintUnlockQuery{TeamID: &all[0].TeamID, Search: all[0].TeamName, PageSize: 200})
	require.NoError(t, err)
	require.EqualValues(t, len(items), total)
	require.NotEmpty(t, items)
	for _, item := range items {
		require.Equal(t, all[0].TeamID, item.TeamID)
	}
	_, _, total, err = f.uc.ListHintUnlocksPage(ctx, f.eventID, event.HintUnlockQuery{Search: "no such name"})
	require.NoError(t, err)
	require.Zero(t, total)
	_, _, _, err = f.uc.ListHintUnlocksPage(ctx, f.eventID, event.HintUnlockQuery{Cursor: "junk"})
	require.ErrorIs(t, err, event.ErrListQueryInvalid)
}
