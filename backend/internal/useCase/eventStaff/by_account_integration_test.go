package eventStaff_test

import (
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	userModel "github.com/cybericebox/platform/backend/internal/model/user"
	"github.com/cybericebox/platform/backend/internal/useCase/eventStaff"
)

// A person chosen from the search is named by their account: the same rules as for their address apply.
func TestStaffAndHeadByAccount(t *testing.T) {
	f := newFixture(t)
	jury := f.user("jury@x.test", "active", "user")
	next := f.user("next@x.test", "active", "user")

	got, err := f.uc.GrantStaff(f.as(f.owner), f.event.ID, eventStaff.GrantInput{UserID: jury, Role: rights.RoleEventJury})
	require.NoError(t, err)
	require.Equal(t, "jury@x.test", got.Email)
	require.True(t, f.roles(jury)[rights.RoleEventJury])

	_, err = f.uc.GrantStaff(f.as(f.owner), f.event.ID, eventStaff.GrantInput{UserID: uuid.Must(uuid.NewV7()), Role: rights.RoleEventJury})
	requireErr(t, err, userModel.ErrUserNotFound)
	// Somebody without the right learns nothing about the account.
	_, err = f.uc.GrantStaff(f.as(next), f.event.ID, eventStaff.GrantInput{UserID: uuid.Must(uuid.NewV7()), Role: rights.RoleEventJury})
	require.Error(t, err)
	require.NotErrorIs(t, err, userModel.ErrUserNotFound.Err())

	res, err := f.uc.SetHead(f.as(f.owner), f.event.ID, eventStaff.HeadInput{UserID: next})
	require.NoError(t, err)
	require.False(t, res.Pending)
	require.Equal(t, next, f.head())
}
