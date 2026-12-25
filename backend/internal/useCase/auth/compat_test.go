package auth_test

import (
	"context"
	"slices"
	"testing"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/model/rbac"
	"github.com/cybericebox/platform/backend/internal/useCase/auth"
)

// The role and the permissions the sites show follow the rights held on everything.
func TestSelfAccessFollowsTheRights(t *testing.T) {
	uc := auth.NewAuthUseCase(auth.Dependencies{Accounts: testAccounts(), Sessions: testSessions(t)})
	for _, tc := range []struct {
		held, shown rbac.Role
		has, lacks  rbac.Permission
	}{
		{rbac.RoleSuperAdmin, rbac.RoleSuperAdmin, rbac.PermAll, rbac.PermSelf},
		{rbac.RoleAdmin, rbac.RoleAdmin, rbac.PermUsersInvite, rbac.PermPlatformSettingsRead},
		{rbac.RoleAdminViewer, rbac.RoleAdminViewer, rbac.PermPlatformSettingsRead, rbac.PermUsersInvite},
		{rbac.RoleUser, rbac.RoleUser, rbac.PermSelf, rbac.PermUsersRead},
	} {
		id := uuid.Must(uuid.NewV7())
		holdsRole(id, tc.held)
		role, permissions, err := uc.SelfAccess(context.Background(), id)
		if err != nil {
			t.Fatal(err)
		}
		if role != tc.shown || !slices.Contains(permissions, tc.has) || slices.Contains(permissions, tc.lacks) {
			t.Errorf("%s: role %s, permissions %v", tc.held, role, permissions)
		}
	}
}
