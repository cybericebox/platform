package postgres_test

import (
	"context"
	"testing"

	"github.com/golang-migrate/migrate/v4"
	migratepgx "github.com/golang-migrate/migrate/v4/database/pgx/v5"
	"github.com/jackc/pgx/v5/stdlib"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/testhelpers"
)

// Migration 0318 takes the copying of modules from the stored administrator and catalog roles; going down returns it.
func TestModuleCopyMigrationTakesTheRightFromTheStoredRoles(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	sqlDB := stdlib.OpenDBFromPool(db.Pool)
	defer func() { _ = sqlDB.Close() }()
	driver, err := migratepgx.WithInstance(sqlDB, &migratepgx.Config{})
	require.NoError(t, err)
	m, err := migrate.NewWithDatabaseInstance("file://migrations", "postgres", driver)
	require.NoError(t, err)
	defer func() { _, _ = m.Close() }()
	holders := func() (out []string) {
		require.NoError(t, db.Pool.QueryRow(context.Background(), `SELECT array_agg(r.key ORDER BY r.key) FROM access_roles r
			JOIN access_role_rights x ON x.role_key = r.key AND x.right_key = 'module.copy' WHERE r.kind = 'platform' AND r.key <> 'super_admin'`).Scan(&out))
		return out
	}

	require.NoError(t, m.Migrate(317))
	require.Equal(t, []string{"admin", "catalog_manager"}, holders())
	require.NoError(t, m.Steps(1))
	require.Empty(t, holders())
	require.NoError(t, m.Steps(-1))
	require.Equal(t, []string{"admin", "catalog_manager"}, holders())
}
