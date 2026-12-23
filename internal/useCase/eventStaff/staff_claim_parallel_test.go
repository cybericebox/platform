package eventStaff_test

import (
	"context"
	"sync"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/cybericebox/backend/internal/authz/rights"
	"github.com/cybericebox/backend/internal/useCase/eventStaff"
)

// The same person signs in twice at once (two tabs, a retry): both calls end without an error, every invitation is claimed once.
func TestClaimInvitations_TwoSignInsOfOnePersonAtOnce(t *testing.T) {
	f := newFixture(t)
	ctx := f.as(f.owner)
	for _, in := range []eventStaff.GrantInput{{Email: "late@x.test", Role: rights.RoleEventModerator}, {Email: "late@x.test", Role: rights.RoleEventJury}, {Email: "late@x.test", Role: rights.RoleEventAnalyst}} {
		_, err := f.uc.GrantStaff(ctx, f.event.ID, in)
		require.NoError(t, err)
	}
	late := f.user("late@x.test", "active", "user")
	var wg sync.WaitGroup
	errs := make([]error, 6)
	for i := range errs {
		wg.Add(1)
		go func() {
			defer wg.Done()
			errs[i] = f.uc.ClaimInvitations(context.Background(), late)
		}()
	}
	wg.Wait()
	for _, err := range errs {
		require.NoError(t, err)
	}
	require.Equal(t, 3, f.closedAs("claimed"))
	require.Equal(t, 1, f.managerRows(late))
	r := f.roles(late)
	require.True(t, r["event_jury"] && r["event_analyst"])
}
