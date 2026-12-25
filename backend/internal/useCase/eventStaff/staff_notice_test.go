package eventStaff_test

import (
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
)

// A grant and its removal, again and again, tells the person each time (a notice with the event name and the role): the pause
// and the cap look only at the letters of addresses without an account.
func TestNotice_AGrantRemoveGrantCycleTellsThePersonOnce(t *testing.T) {
	f := newFixture(t)
	f.user("victim@x.test", "active", "user")
	ctx := f.as(f.owner)
	for i := 0; i < 5; i++ {
		require.NoError(t, f.give(ctx, "victim@x.test", rights.RoleEventJury, nil))
		item := f.itemFor(ctx, rights.RoleEventJury, "victim@x.test")
		require.NotNil(t, item)
		require.NoError(t, f.uc.RemoveStaff(ctx, f.event.ID, item.ID))
	}
	require.LessOrEqual(t, f.scalar(`SELECT count(*) FROM signal_outbox WHERE signal_type = 'event.manager.assigned'`), 1, "five notices to one person in a row")
}

// A different role, or a different person, is its own notice, and an hour later the person is told again.
func TestNotice_ADifferentRoleOrAnotherHourIsAnotherNotice(t *testing.T) {
	f := newFixture(t)
	f.user("victim@x.test", "active", "user")
	ctx := f.as(f.owner)
	count := func() int {
		return f.scalar(`SELECT count(*) FROM signal_outbox WHERE signal_type = 'event.manager.assigned'`)
	}
	require.NoError(t, f.give(ctx, "victim@x.test", rights.RoleEventJury, nil))
	require.NoError(t, f.give(ctx, "victim@x.test", rights.RoleEventAnalyst, nil))
	require.Equal(t, 2, count())
	require.NoError(t, f.uc.RemoveStaff(ctx, f.event.ID, f.itemFor(ctx, rights.RoleEventJury, "victim@x.test").ID))
	f.exec(`UPDATE signal_outbox SET occurred_at = now() - interval '2 hours'`)
	require.NoError(t, f.give(ctx, "victim@x.test", rights.RoleEventJury, nil))
	require.Equal(t, 3, count())
}
