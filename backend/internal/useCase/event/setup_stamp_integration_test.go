package event_test

import (
	"context"
	"testing"

	"github.com/stretchr/testify/require"
)

// The setup stamp moves when something of the preparation changes and stands still otherwise.
func TestSetupStampMovesWithThePreparation(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	stamp := func() string {
		stamps, err := f.uc.StaffStampsOf(ctx, f.eventID)
		require.NoError(t, err)
		require.NotEmpty(t, stamps.Setup)
		return stamps.Setup
	}
	first := stamp()
	_, err := f.submit("ICE{wrong}")
	require.NoError(t, err)
	require.Equal(t, first, stamp(), "an answer is no part of the preparation")

	page := f.taskAccessPage(t, "rules")
	second := stamp()
	require.NotEqual(t, first, second)
	_, err = f.db.Pool.Exec(ctx, `UPDATE event_pages SET title = 'Other' WHERE id = $1`, page)
	require.NoError(t, err)
	require.NotEqual(t, second, stamp())
}
