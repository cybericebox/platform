package auth_test

import (
	"context"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/model/rbac"
)

// Setting the role of an account takes away what the person was given, whatever the old role column says: it may show
// nothing while the grant tables hold a role.
func TestSettingTheRoleTakesTheGrantsAway(t *testing.T) {
	ctx := context.Background()
	e := newFactorEnv(t, true)
	exec := func(sql string, args ...any) {
		t.Helper()
		_, err := e.db.Pool.Exec(ctx, sql, args...)
		require.NoError(t, err)
	}
	exec(`UPDATE users SET status = 'active' WHERE id = $1`, e.userID)
	exec(`INSERT INTO access_grants (subject_id, role_key) VALUES ($1, 'super_admin')`, e.userID)
	// A composed role too: the role column never knew it.
	exec(`INSERT INTO access_roles (key, name, kind) VALUES ('custom_desk', 'Desk', 'platform')`)
	exec(`INSERT INTO access_role_rights (role_key, right_key) VALUES ('custom_desk', 'users.view')`)
	for i, given := range []string{"support", "admin", "custom_desk"} {
		person := uuid.Must(uuid.NewV7())
		exec(`INSERT INTO users (id, email, role, status, created_at, updated_at) VALUES ($1, $2, 'user', 'active', now(), now())`,
			person, given+"@example.test")
		exec(`INSERT INTO access_grants (subject_id, role_key) VALUES ($1, $2)`, person, given)
		// The column disagrees with the grants.
		exec(`UPDATE users SET role = 'user' WHERE id = $1 AND role <> 'user'`, person)
		exec(`INSERT INTO access_grants (subject_id, role_key) VALUES ($1, $2) ON CONFLICT DO NOTHING`, person, given)

		require.NoError(t, e.uc.UpdateUserRole(e.signedIn(0), person, rbac.RoleUser), "case %d", i)
		var held int
		require.NoError(t, e.db.Pool.QueryRow(ctx, `SELECT count(*) FROM access_grants WHERE subject_id = $1`, person).Scan(&held))
		require.Zerof(t, held, "%s stays with the person", given)
	}
	// The last holder of full access is kept, whatever the column says.
	exec(`UPDATE users SET role = 'user' WHERE id = $1`, e.userID)
	exec(`INSERT INTO access_grants (subject_id, role_key) VALUES ($1, 'super_admin') ON CONFLICT DO NOTHING`, e.userID)
	err := e.uc.DeleteAccount(e.signedIn(0), e.userID, factorPass)
	require.Errorf(t, err, "the last full access went")
}
