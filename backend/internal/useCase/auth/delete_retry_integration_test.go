package auth_test

import (
	"context"
	"testing"

	"github.com/stretchr/testify/require"
)

// A deletion is one change of the database: when any part of it fails the account stays whole, and asking again
// finishes it.
func TestDeletionThatFailsLeavesTheAccountWholeAndCanBeAskedAgain(t *testing.T) {
	ctx := context.Background()
	e := newFactorEnv(t, true)
	exec := func(sql string, args ...any) {
		t.Helper()
		_, err := e.db.Pool.Exec(ctx, sql, args...)
		require.NoError(t, err)
	}
	one := func(sql string) (n int) {
		t.Helper()
		require.NoError(t, e.db.Pool.QueryRow(ctx, sql, e.userID).Scan(&n))
		return n
	}
	exec(`UPDATE users SET status = 'active' WHERE id = $1`, e.userID)
	exec(`INSERT INTO user_providers (id, user_id, provider, provider_user_id) VALUES (gen_random_uuid(), $1, 'google', 'g-1')`, e.userID)
	exec(`CREATE FUNCTION refuse_provider_delete() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN RAISE EXCEPTION 'no'; END $f$`)
	exec(`CREATE TRIGGER refuse_provider_delete BEFORE DELETE ON user_providers FOR EACH ROW EXECUTE FUNCTION refuse_provider_delete()`)

	require.Error(t, e.uc.DeleteAccount(e.signedIn(0), e.userID, factorPass))
	require.Equal(t, 1, one(`SELECT count(*) FROM users WHERE id = $1 AND deleted_at IS NULL AND email NOT LIKE 'deleted+%'`), "nothing changed")

	exec(`DROP TRIGGER refuse_provider_delete ON user_providers`)
	require.NoError(t, e.uc.DeleteAccount(e.signedIn(0), e.userID, factorPass))
	require.Equal(t, 1, one(`SELECT count(*) FROM users WHERE id = $1 AND deleted_at IS NOT NULL`))
	require.Zero(t, one(`SELECT count(*) FROM user_providers WHERE user_id = $1`))
}
