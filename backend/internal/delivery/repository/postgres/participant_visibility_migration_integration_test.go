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

// The participant visibility migration keeps what existing events show today: a hidden scoreboard gets no solves
// (hidden), every other event keeps names; the other three settings keep today's behavior (own points, the full
// results and the last answer shown).
func TestParticipantVisibilityMigrationKeepsTodaysBehavior(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	now := time.Now()
	owner, err := userRepo.New(db.Queries).Create(ctx, userModel.NewIncompleteUser(uuid.Must(uuid.NewV7()), "owner@visibility.test", now))
	require.NoError(t, err)
	byVisibility := map[eventConfigModel.Visibility]uuid.UUID{}
	for i, visibility := range []eventConfigModel.Visibility{eventConfigModel.VisibilityHidden, eventConfigModel.VisibilityPrivate, eventConfigModel.VisibilityPublic} {
		e, eventErr := eventModel.NewEvent("visibility-"+string(rune('a'+i)), "Visibility", now.Add(-time.Hour), time.Time{}, owner.ID, now)
		require.NoError(t, eventErr)
		created, eventErr := eventRepo.New(db.Queries).Create(ctx, e)
		require.NoError(t, eventErr)
		config := eventConfigModel.NewEventConfig(created.ID, now)
		config.ScoreboardVisibility = visibility
		_, eventErr = eventConfigRepo.New(db.Queries).Create(ctx, config)
		require.NoError(t, eventErr)
		byVisibility[visibility] = created.ID
	}

	sqlDB := stdlib.OpenDBFromPool(db.Pool)
	defer func() { _ = sqlDB.Close() }()
	driver, err := migratepgx.WithInstance(sqlDB, &migratepgx.Config{})
	require.NoError(t, err)
	m, err := migrate.NewWithDatabaseInstance("file://migrations", "postgres", driver)
	require.NoError(t, err)
	defer func() { _, _ = m.Close() }()

	// Back to the schema before the settings existed (migration 0266, on top of 0263; the events keep their scoreboard visibility),
	// then forward. By number, not by one step: later migrations sit on top of it.
	require.NoError(t, m.Migrate(263))
	require.NoError(t, m.Up())

	type row struct {
		solves, detail string
		ownPoints      bool
		team           string
	}
	read := func(id uuid.UUID) (r row) {
		require.NoError(t, db.Pool.QueryRow(ctx, `SELECT solves_visibility, results_detail, show_own_points, team_detail FROM event_configs WHERE event_id = $1`, id).
			Scan(&r.solves, &r.detail, &r.ownPoints, &r.team))
		return r
	}
	require.Equal(t, row{"hidden", "full", true, "normal"}, read(byVisibility[eventConfigModel.VisibilityHidden]))
	require.Equal(t, row{"names", "full", true, "normal"}, read(byVisibility[eventConfigModel.VisibilityPrivate]))
	require.Equal(t, row{"names", "full", true, "normal"}, read(byVisibility[eventConfigModel.VisibilityPublic]))

	// A new event: names (the column default and the domain default agree).
	e, err := eventModel.NewEvent("visibility-new", "Visibility", now.Add(-time.Hour), time.Time{}, owner.ID, now)
	require.NoError(t, err)
	created, err := eventRepo.New(db.Queries).Create(ctx, e)
	require.NoError(t, err)
	_, err = eventConfigRepo.New(db.Queries).Create(ctx, eventConfigModel.NewEventConfig(created.ID, now))
	require.NoError(t, err)
	require.Equal(t, row{"names", "full", true, "normal"}, read(created.ID))
}
