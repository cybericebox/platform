package eventStaff_test

import (
	"context"
	"errors"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/useCase/eventStaff"
)

// One invitation that fails for good must not keep the others of the address unclaimed at every sign-in: each one is claimed in a
// transaction of its own, the failing one stays open and the others go on.
func TestClaim_APoisonedInvitationDoesNotLoseTheOthers(t *testing.T) {
	f := newFixture(t)
	ctx := f.as(f.owner)
	for _, in := range []eventStaff.GrantInput{{Email: "late@x.test", Role: rights.RoleEventModerator}, {Email: "late@x.test", Role: rights.RoleEventJury}} {
		_, err := f.uc.GrantStaff(ctx, f.event.ID, in)
		require.NoError(t, err)
	}
	late := f.user("late@x.test", "active", "user")
	f.old.refuse = errors.New("the old model fails for this invitation for good")
	require.Error(t, f.uc.ClaimInvitations(context.Background(), late), "the failure is returned for the caller to log")
	require.Error(t, f.uc.ClaimInvitations(context.Background(), late))
	require.True(t, f.roles(late)["event_jury"], "one failing invitation keeps every other invitation of the address unclaimed")
	require.Equal(t, 1, f.invitations(), "the failing invitation stays open")
	f.old.refuse = nil
	require.NoError(t, f.uc.ClaimInvitations(context.Background(), late))
	require.Zero(t, f.invitations())
	require.Equal(t, 1, f.managerRows(late))
}
