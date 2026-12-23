package eventStaff_test

import (
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/cybericebox/backend/internal/authz/rights"
	accessGroupModel "github.com/cybericebox/backend/internal/model/accessGroup"
	"github.com/cybericebox/backend/internal/useCase/eventStaff"
)

// The addresses of the staff are for those who may change the staff. A moderator or an observer reads names and roles; the
// invitations (an address and nothing else) are not listed to them.
func TestList_AddressesAreForThoseWhoMayChangeTheStaff(t *testing.T) {
	f := newFixture(t)
	ctx := f.as(f.owner)
	f.user("analyst@x.test", "active", "user")
	require.NoError(t, f.give(ctx, "analyst@x.test", rights.RoleEventAnalyst, nil))
	require.NoError(t, f.give(ctx, "late@x.test", rights.RoleEventAnalyst, nil))
	mod := f.user("mod@x.test", "active", "user")
	f.makeManager(1, mod)
	obs := f.user("obs@x.test", "active", "user")
	f.makeManager(2, obs)

	for _, caller := range []string{"owner", "mod", "obs"} {
		who := map[string]string{"owner": "", "mod": "mod", "obs": "obs"}[caller]
		var l eventStaff.List
		var err error
		switch caller {
		case "owner":
			l, err = f.uc.ListStaff(ctx, f.event.ID)
		case "mod":
			// A moderator does not handle the staff and does not read the page.
			_, err = f.uc.ListStaff(f.as(mod), f.event.ID)
			requireErr(t, err, accessGroupModel.ErrNotHeld)
			continue
		default:
			l, err = f.uc.ListStaff(f.as(obs), f.event.ID)
		}
		require.NoError(t, err, who)
		var people, invitations, withAddress int
		for _, it := range l.Items {
			switch it.Kind {
			case eventStaff.KindInvitation:
				invitations++
			case eventStaff.KindPerson:
				people++
			}
			if it.Email != "" {
				withAddress++
			}
			require.NotEmpty(t, it.Role)
		}
		if caller == "owner" {
			require.Equal(t, 1, invitations)
			require.Equal(t, people+invitations, withAddress, "the one who may change the staff reads every address")
			continue
		}
		require.Zero(t, invitations, caller+" reads the invitations")
		require.Zero(t, withAddress, caller+" reads an address")
		require.Greater(t, people, 1)
		for _, it := range l.Items {
			require.NotEmpty(t, it.FirstName, "the names stay")
		}
	}
}
