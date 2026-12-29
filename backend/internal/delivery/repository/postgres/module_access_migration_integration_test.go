package postgres_test

import (
	"context"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/golang-migrate/migrate/v4"
	migratepgx "github.com/golang-migrate/migrate/v4/database/pgx/v5"
	"github.com/jackc/pgx/v5/stdlib"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/testhelpers"
)

// Migration 0315 names the creator of a catalog module its owner and gives the owners of events the use of what their
// events could use; going down takes exactly that back.
func TestModuleAccessMigrationKeepsWhatEventsHad(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	sqlDB := stdlib.OpenDBFromPool(db.Pool)
	defer func() { _ = sqlDB.Close() }()
	driver, err := migratepgx.WithInstance(sqlDB, &migratepgx.Config{})
	require.NoError(t, err)
	m, err := migrate.NewWithDatabaseInstance("file://migrations", "postgres", driver)
	require.NoError(t, err)
	defer func() { _, _ = m.Close() }()
	require.NoError(t, m.Migrate(314))
	// The event is written by today's queries, which name the column of a later migration.
	rtExec(t, db, `ALTER TABLE events ADD COLUMN publish_held_at timestamptz`)
	rtExec(t, db, `ALTER TABLE events ADD COLUMN publish_unchecked boolean NOT NULL DEFAULT false`)

	author, organiser := mustSeedUser(t, db, "module-author@test.test"), mustSeedUser(t, db, "module-organiser@test.test")
	event := mustSeedEventForParticipants(t, db, "modmig")
	rtExec(t, db, `INSERT INTO event_access_grants (event_id, subject_id, role_key) VALUES ($1, $2, 'event_owner') ON CONFLICT DO NOTHING`, event.ID, organiser)
	open, closed := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	rtExec(t, db, `INSERT INTO exercises (id, name, access_level, created_by, created_at, updated_at) VALUES ($1, 'open', 1, $3, now(), now()), ($2, 'closed', 1, NULL, now(), now())`, open, closed, author)
	rtExec(t, db, `INSERT INTO exercise_event_access (exercise_id, event_id) VALUES ($1, $2)`, open, event.ID)

	require.NoError(t, m.Steps(1))
	roles := func(person uuid.UUID) (out []string) {
		require.NoError(t, db.Pool.QueryRow(ctx, `SELECT COALESCE(array_agg(e.name || ':' || g.role_key ORDER BY e.name), '{}') FROM module_access_grants g JOIN exercises e ON e.id = g.exercise_id WHERE g.subject_id = $1`, person).Scan(&out))
		return out
	}
	require.Equal(t, []string{"open:module_owner"}, roles(author))
	require.Equal(t, []string{"open:module_uses"}, roles(organiser))

	require.NoError(t, m.Steps(-1))
	require.Empty(t, roles(author))
	require.Empty(t, roles(organiser))
}
