package eventStaff_test

import (
	"context"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/cybericebox/backend/internal/authz"
)

// An invitation does not outlive the rights of its author, and does not outlive the author's account either: a blocked author.
func TestClaim_AnInvitationOfABlockedAuthorIsRefused(t *testing.T) {
	f := newFixture(t)
	manager := f.user("manager@x.test", "active", "user")
	f.grantRow(f.event.ID, manager, "event_manager", nil)
	require.NoError(t, f.give(f.as(manager), "late@x.test", authz.EventJury, nil))
	f.exec(`UPDATE users SET status = 'blocked' WHERE id = $1`, manager)
	late := f.user("late@x.test", "active", "user")
	require.NoError(t, f.uc.ClaimInvitations(context.Background(), late))
	require.False(t, f.holds(late, authz.EventVerdictsDecide), "a blocked person's invitation made a juror")
}


// The same for an author whose account was deleted (the tombstone row stays, its grants too).
func TestClaim_AnInvitationOfADeletedAuthorIsRefused(t *testing.T) {
	f := newFixture(t)
	manager := f.user("manager@x.test", "active", "user")
	f.grantRow(f.event.ID, manager, "event_manager", nil)
	require.NoError(t, f.give(f.as(manager), "late@x.test", authz.EventJury, nil))
	f.exec(`UPDATE users SET deleted_at = now(), status = 'blocked' WHERE id = $1`, manager)
	late := f.user("late@x.test", "active", "user")
	require.NoError(t, f.uc.ClaimInvitations(context.Background(), late))
	require.False(t, f.holds(late, authz.EventVerdictsDecide), "a deleted person's invitation made a juror")
}

