package postgres_test

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/golang-migrate/migrate/v4"
	migratepgx "github.com/golang-migrate/migrate/v4/database/pgx/v5"
	"github.com/jackc/pgx/v5/stdlib"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventConfigRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	eventConfigModel "github.com/cybericebox/platform/backend/internal/model/eventConfig"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
)

// Migration 0330: the events that had the sign-in by code on become on-site, all others online.
func TestMigration0330EventVenue(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	sqlDB := stdlib.OpenDBFromPool(db.Pool)
	defer func() { _ = sqlDB.Close() }()
	driver, err := migratepgx.WithInstance(sqlDB, &migratepgx.Config{})
	require.NoError(t, err)
	m, err := migrate.NewWithDatabaseInstance("file://migrations", "postgres", driver)
	require.NoError(t, err)
	defer func() { _, _ = m.Close() }()

	// two events with settings, seeded by the current code, then taken back to the schema before the venue
	configs := eventConfigRepo.New(db.Queries)
	room := mustSeedEventForParticipants(t, db, "venueroom").ID
	web := mustSeedEventForParticipants(t, db, "venueweb").ID
	for _, id := range []uuid.UUID{room, web} {
		_, err = configs.Create(ctx, eventConfigModel.NewEventConfig(id, time.Now()))
		require.NoError(t, err)
	}
	require.NoError(t, m.Migrate(326))
	_, err = db.Pool.Exec(ctx, "UPDATE event_configs SET sign_in_code_enabled = true WHERE event_id = $1", room)
	require.NoError(t, err)

	require.NoError(t, m.Up())
	venue := func(id any) (v string) {
		t.Helper()
		require.NoError(t, db.Pool.QueryRow(ctx, "SELECT venue FROM event_configs WHERE event_id = $1", id).Scan(&v))
		return v
	}
	require.Equal(t, "onsite", venue(room))
	require.Equal(t, "online", venue(web))

	// the database holds the values and the rule of the code
	_, err = db.Pool.Exec(ctx, "UPDATE event_configs SET venue = 'moon' WHERE event_id = $1", web)
	require.Error(t, err)
	_, err = db.Pool.Exec(ctx, "UPDATE event_configs SET sign_in_code_enabled = true WHERE event_id = $1", web)
	require.Error(t, err)

	// a copy takes the venue of its source
	require.NoError(t, db.Queries.CopyEventConfig(ctx, postgres.CopyEventConfigParams{NewEventID: web, SourceEventID: room}))
	require.Equal(t, "onsite", venue(web))
}
