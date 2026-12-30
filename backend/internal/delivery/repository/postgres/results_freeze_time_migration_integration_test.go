package postgres_test

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/golang-migrate/migrate/v4"
	migratepgx "github.com/golang-migrate/migrate/v4/database/pgx/v5"
	_ "github.com/golang-migrate/migrate/v4/source/file"
	"github.com/jackc/pgx/v5/stdlib"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventConfigRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/userRepo"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventConfigModel "github.com/cybericebox/platform/backend/internal/model/eventConfig"
	userModel "github.com/cybericebox/platform/backend/internal/model/user"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
)

// Migration 0349: a hidden last answer (minimal) stays hidden, every other level becomes the shown one; an existing
// event counts its freeze back from the finish.
func TestResultsFreezeTimeMigrationKeepsWhatEventsShow(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	now := time.Now()
	owner, err := userRepo.New(db.Queries).Create(ctx, userModel.NewIncompleteUser(uuid.Must(uuid.NewV7()), "owner@freeze.test", now))
	require.NoError(t, err)

	sqlDB := stdlib.OpenDBFromPool(db.Pool)
	defer func() { _ = sqlDB.Close() }()
	driver, err := migratepgx.WithInstance(sqlDB, &migratepgx.Config{})
	require.NoError(t, err)
	m, err := migrate.NewWithDatabaseInstance("file://migrations", "postgres", driver)
	require.NoError(t, err)
	defer func() { _, _ = m.Close() }()

	before := []string{"minimal", "normal", "full"}
	ids := make([]uuid.UUID, len(before))
	for i := range before {
		e, eventErr := eventModel.NewEvent("freeze-"+before[i], "Freeze", now.Add(-time.Hour), time.Time{}, owner.ID, now)
		require.NoError(t, eventErr)
		created, eventErr := eventRepo.New(db.Queries).Create(ctx, e)
		require.NoError(t, eventErr)
		_, eventErr = eventConfigRepo.New(db.Queries).Create(ctx, eventConfigModel.NewEventConfig(created.ID, now))
		require.NoError(t, eventErr)
		ids[i] = created.ID
	}

	require.NoError(t, m.Migrate(348))
	for i, id := range ids {
		_, err = db.Pool.Exec(ctx, `UPDATE event_configs SET team_detail = $2 WHERE event_id = $1`, id, before[i])
		require.NoError(t, err)
	}
	require.NoError(t, m.Up())

	for i, want := range []string{"minimal", "normal", "normal"} {
		var detail, mode string
		require.NoError(t, db.Pool.QueryRow(ctx, `SELECT team_detail, results_freeze_start_mode FROM event_configs WHERE event_id = $1 AND results_freeze_at IS NULL`, ids[i]).Scan(&detail, &mode))
		require.Equal(t, want, detail, before[i])
		require.Equal(t, "before_finish", mode)
	}
}
