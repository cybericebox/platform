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

// Migration 0358 makes a narrower gate on the tasks (answers only, machines only) the full one and leaves the rest.
func TestFullTaskGatesMigration(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	sqlDB := stdlib.OpenDBFromPool(db.Pool)
	defer func() { _ = sqlDB.Close() }()
	driver, err := migratepgx.WithInstance(sqlDB, &migratepgx.Config{})
	require.NoError(t, err)
	m, err := migrate.NewWithDatabaseInstance("file://migrations", "postgres", driver)
	require.NoError(t, err)
	defer func() { _, _ = m.Close() }()
	require.NoError(t, m.Migrate(357))

	// Only the gate column matters here: the rows go in without their event and page.
	gates := map[string]string{
		`["challenge.submit"]`:                                 `["challenge.view"]`,
		`["lab.access", "team.manage"]`:                        `["challenge.view", "team.manage"]`,
		`["challenge.view", "challenge.submit", "lab.access"]`: `["challenge.view"]`,
		`["team.join_or_create"]`:                              `["team.join_or_create"]`,
		`[]`:                                                   `[]`,
	}
	conn, err := db.Pool.Acquire(ctx)
	require.NoError(t, err)
	_, err = conn.Exec(ctx, `SET session_replication_role = replica`)
	require.NoError(t, err)
	pages := map[string]string{}
	for before, after := range gates {
		var page string
		require.NoError(t, conn.QueryRow(ctx, `INSERT INTO event_page_gates (page_id, event_id, blocks, version, updated_at)
			VALUES (gen_random_uuid(), gen_random_uuid(), $1::jsonb, 1, now()) RETURNING page_id::text`, before).Scan(&page))
		pages[page] = after
	}
	_, err = conn.Exec(ctx, `SET session_replication_role = origin`)
	require.NoError(t, err)
	conn.Release()

	require.NoError(t, m.Steps(1))
	for page, want := range pages {
		var got string
		require.NoError(t, db.Pool.QueryRow(ctx, `SELECT blocks::text FROM event_page_gates WHERE page_id = $1`, page).Scan(&got))
		require.JSONEq(t, want, got)
	}
}
