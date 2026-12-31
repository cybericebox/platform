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

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventExerciseRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/exerciseRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
)

// Migration 0303 closes what was open to every event, except in the events that already use it; the event's picker
// then tells how often a module was shown and names only the events the viewer is in the team of.
func TestCatalogClosedByDefault(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	exercises := exerciseRepo.New(db.Queries)
	events := eventRepo.New(db.Queries)

	sqlDB := stdlib.OpenDBFromPool(db.Pool)
	defer func() { _ = sqlDB.Close() }()
	driver, err := migratepgx.WithInstance(sqlDB, &migratepgx.Config{})
	require.NoError(t, err)
	m, err := migrate.NewWithDatabaseInstance("file://migrations", "postgres", driver)
	require.NoError(t, err)
	defer func() { _, _ = m.Close() }()
	require.NoError(t, m.Migrate(301))
	// The data is written by today's queries, which name the columns of later migrations.
	_, err = db.Pool.Exec(ctx, `ALTER TABLE exercise_versions ADD COLUMN sources jsonb, ADD COLUMN expected_minutes integer NOT NULL DEFAULT 0; ALTER TABLE events ADD COLUMN publish_held_at timestamptz; ALTER TABLE events ADD COLUMN publish_unchecked boolean NOT NULL DEFAULT false; ALTER TABLE event_exercises ADD COLUMN shown_before_open boolean NOT NULL DEFAULT true, ADD COLUMN kept_after_close boolean`)
	require.NoError(t, err)

	now := time.Now()
	event := func(tag, name string, startedAgo time.Duration) uuid.UUID {
		return mustCreateEvent(t, events, tag, name, now.Add(-startedAgo), time.Time{}, uuid.Nil, now).ID
	}
	own := event("closedown", "Own CTF", 48*time.Hour)
	foreign := event("closedforeign", "Foreign CTF", 24*time.Hour)
	planned := event("closedplanned", "Planned CTF", -48*time.Hour)
	newcomer := event("closednew", "New CTF", time.Hour)

	open := func(name string) (uuid.UUID, uuid.UUID) {
		entry := mustCreateExercise(t, exercises, name)
		version, err := exercises.ForceUpsertDraft(ctx, entry.ID, uuid.Must(uuid.NewV7()), exerciseModel.ExerciseVersion{Variants: itVariants()}, itNow, uuid.NullUUID{})
		require.NoError(t, err)
		_, err = exercises.Publish(ctx, entry.ID, itNow)
		require.NoError(t, err)
		_, err = db.Pool.Exec(ctx, `UPDATE exercises SET access_level = 0 WHERE id = $1`, entry.ID)
		require.NoError(t, err)
		return entry.ID, version.ID
	}
	used, usedVersion := open("Closed used")
	unused, _ := open("Closed unused")
	for _, eventID := range []uuid.UUID{own, foreign, planned} {
		_, err := db.Queries.CreateEventExercise(ctx, postgres.CreateEventExerciseParams{
			ID: uuid.Must(uuid.NewV7()), EventID: eventID, ExerciseID: used, ExerciseVersionID: usedVersion, Revision: 1, CreatedAt: now,
		})
		require.NoError(t, err)
	}

	_, err = db.Pool.Exec(ctx, `ALTER TABLE exercise_versions DROP COLUMN sources, DROP COLUMN expected_minutes; ALTER TABLE events DROP COLUMN publish_held_at; ALTER TABLE events DROP COLUMN publish_unchecked; ALTER TABLE event_exercises DROP COLUMN shown_before_open, DROP COLUMN kept_after_close`)
	require.NoError(t, err)
	require.NoError(t, m.Up())

	level := func(id uuid.UUID) (value int16) {
		require.NoError(t, db.Pool.QueryRow(ctx, `SELECT access_level FROM exercises WHERE id = $1`, id).Scan(&value))
		return value
	}
	require.Equal(t, int16(exerciseModel.AccessSelectedEvents), level(used))
	require.Equal(t, int16(exerciseModel.AccessNone), level(unused))
	available := func(exerciseID, eventID uuid.UUID) bool {
		var ok bool
		require.NoError(t, db.Pool.QueryRow(ctx, `SELECT exercise_available_to_event($1, $2)`, exerciseID, eventID).Scan(&ok))
		return ok
	}
	for _, eventID := range []uuid.UUID{own, foreign, planned} {
		require.True(t, available(used, eventID))
	}
	require.False(t, available(used, newcomer))
	require.False(t, available(unused, own))

	viewer := mustSeedUser(t, db, "closed-viewer@test.test")
	for _, eventID := range []uuid.UUID{own, newcomer} {
		_, err = db.Queries.CreateEventManager(ctx, postgres.CreateEventManagerParams{EventID: eventID, UserID: viewer, Role: 1, CreatedAt: now})
		require.NoError(t, err)
	}
	require.NoError(t, exercises.ReplaceAccessEvents(ctx, used, []uuid.UUID{own, foreign, planned, newcomer}))
	// The picker offers what the viewer may use.
	rtExec(t, db, `UPDATE users SET status = 'active' WHERE id = $1`, viewer)
	rtExec(t, db, `INSERT INTO module_access_grants (exercise_id, subject_id, role_key) VALUES ($1, $2, 'module_uses')`, used, viewer)

	// The new event sees two earlier showings (a planned event has shown nothing) and only the name of its own.
	items, err := eventExerciseRepo.New(db.Queries).Catalog(ctx, newcomer, eventExerciseRepo.CatalogFilter{Search: "Closed", ViewerID: viewer})
	require.NoError(t, err)
	require.Len(t, items, 1)
	require.Equal(t, 2, items[0].ShownCount)
	require.Equal(t, []string{"Own CTF"}, items[0].ShownEventNames)
	require.NotNil(t, items[0].LastShownAt)
	require.WithinDuration(t, now.Add(-24*time.Hour), *items[0].LastShownAt, time.Second)

	// The own event does not count itself.
	items, err = eventExerciseRepo.New(db.Queries).Catalog(ctx, own, eventExerciseRepo.CatalogFilter{Search: "Closed", ViewerID: viewer})
	require.NoError(t, err)
	require.Len(t, items, 1)
	require.Equal(t, 1, items[0].ShownCount)
	require.Empty(t, items[0].ShownEventNames)
}
