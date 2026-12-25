package auth_test

import (
	"context"
	"errors"
	"testing"

	"github.com/stretchr/testify/require"

	accessRoleModel "github.com/cybericebox/platform/backend/internal/model/accessRole"
)

// Deleting an account takes its roles and group memberships with it, in the same change and with the journal; the last
// holder of full access, through a group too, is not deleted.
func TestDeletedAccountKeepsNoAccess(t *testing.T) {
	ctx := context.Background()
	e := newFactorEnv(t, true)
	exec := func(sql string, args ...any) {
		t.Helper()
		_, err := e.db.Pool.Exec(ctx, sql, args...)
		require.NoError(t, err)
	}
	count := func(sql string) (n int) {
		t.Helper()
		require.NoError(t, e.db.Pool.QueryRow(ctx, sql, e.userID).Scan(&n))
		return n
	}
	exec(`UPDATE users SET status = 'active' WHERE id = $1`, e.userID)
	exec(`INSERT INTO access_groups (id, name) VALUES ('00000000-0000-7000-8000-00000000f020', 'Keys')`)
	exec(`INSERT INTO access_group_members (group_id, user_id) VALUES ('00000000-0000-7000-8000-00000000f020', $1)`, e.userID)
	exec(`INSERT INTO access_grants (subject_type, subject_id, role_key) VALUES ('group', '00000000-0000-7000-8000-00000000f020', 'super_admin')`)
	exec(`INSERT INTO access_grants (subject_id, role_key) VALUES ($1, 'support')`, e.userID)

	err := e.uc.DeleteAccount(e.signedIn(0), e.userID, factorPass)
	require.Truef(t, errors.Is(err, accessRoleModel.ErrLastFullAccess.Err()), "the last full access: %v", err)
	require.Equal(t, 1, count(`SELECT count(*) FROM access_group_members WHERE user_id = $1`), "nothing changed")

	// Somebody else holds full access: the account goes, and everything it held with it.
	exec(`INSERT INTO users (id, email, role, status, created_at, updated_at) VALUES ('00000000-0000-7000-8000-00000000f021', 'other@example.test', 'user', 'active', now(), now())`)
	exec(`INSERT INTO access_grants (subject_id, role_key) VALUES ('00000000-0000-7000-8000-00000000f021', 'super_admin')`)
	require.NoError(t, e.uc.DeleteAccount(e.signedIn(0), e.userID, factorPass))
	require.Zero(t, count(`SELECT count(*) FROM access_grants WHERE subject_id = $1`))
	require.Zero(t, count(`SELECT count(*) FROM access_group_members WHERE user_id = $1`))
	require.Equal(t, 2, count(`SELECT count(*) FROM access_grant_log WHERE subject_id = $1 AND reason = 'account deleted'`))
}
