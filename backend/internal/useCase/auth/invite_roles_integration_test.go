package auth_test

import (
	"context"
	"errors"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	authModel "github.com/cybericebox/platform/backend/internal/model/auth"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	authUseCase "github.com/cybericebox/platform/backend/internal/useCase/auth"
)

// An invitation gives any role of the platform as a grant; the list shows and filters by it, and sending the invitation
// again keeps it. The owner roles are not given this way.
func TestInvitationGivesAnyRoleOfThePlatform(t *testing.T) {
	ctx := context.Background()
	e := newFactorEnv(t, true)
	_, err := e.db.Pool.Exec(ctx, `UPDATE users SET status = 'active' WHERE id = $1`, e.userID)
	require.NoError(t, err)
	_, err = e.db.Pool.Exec(ctx, `INSERT INTO access_grants (subject_id, role_key) VALUES ($1, 'super_admin')`, e.userID)
	require.NoError(t, err)
	as := e.signedIn(0)

	require.NoError(t, e.uc.InviteUser(as, "desk@example.test", rbac.Role("support"), "De", "Sk"))
	list, err := e.uc.ListUsers(as, authUseCase.UsersFilter{Roles: []rbac.Role{"support"}, Page: 1, PageSize: 10})
	require.NoError(t, err)
	require.Len(t, list.Users, 1)
	invited := list.Users[0]
	require.Equal(t, []string{"support"}, invited.Roles)
	require.NotEqual(t, uuid.Nil, invited.ID)

	require.NoError(t, e.uc.ResendUserInvitation(as, invited.ID))
	card, err := e.uc.GetUser(as, invited.ID)
	require.NoError(t, err)
	require.Equal(t, []string{"support"}, card.Roles, "sending the letter again takes nothing away")

	require.NoError(t, e.uc.InviteUser(as, "desk@example.test", rbac.RoleUser, "De", "Sk"))
	card, err = e.uc.GetUser(as, invited.ID)
	require.NoError(t, err)
	require.Equal(t, []string{"user"}, card.Roles, "a new invitation gives the role it names")

	for _, role := range []rbac.Role{"event_owner", "module_owner", "no_such_role"} {
		err = e.uc.InviteUser(as, "other@example.test", role, "O", "T")
		require.Truef(t, errors.Is(err, authModel.ErrInvalidRole.Err()), "%s: %v", role, err)
	}
}
