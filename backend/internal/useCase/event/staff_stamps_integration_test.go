package event_test

import (
	"context"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

func TestStaffStampsMoveWithTheirLists(t *testing.T) {
	f := newStandFixture(t)
	ctx := context.Background()
	read := func() event.StaffStamps {
		t.Helper()
		stamps, err := f.uc.StaffStampsOf(ctx, f.eventID)
		require.NoError(t, err)
		return stamps
	}
	before := read()
	require.Equal(t, before, read())
	_, err := f.db.Pool.Exec(ctx, `UPDATE event_teams SET updated_at = now() + interval '1 second' WHERE id = $1`, f.blueID)
	require.NoError(t, err)
	after := read()
	require.NotEqual(t, before.People, after.People)
	require.Equal(t, before.Attempts, after.Attempts)
	require.Equal(t, before.Stands, after.Stands)
}
