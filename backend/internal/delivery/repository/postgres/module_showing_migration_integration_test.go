package postgres_test

import (
	"context"
	"os"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/testhelpers"
)

// Migration 0301 moves "hints are off for all tasks" onto the tasks themselves, and the two settings of showing into
// one: a module nobody had shown becomes "not chosen" with its tasks shown, a shown one opens at the start as before.
func TestMigration0301MovesTheSettingsOntoTheModulesAndTasks(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	exec := func(query string, args ...any) {
		t.Helper()
		_, err := db.Pool.Exec(ctx, query, args...)
		require.NoError(t, err)
	}
	read := func(path string) string {
		t.Helper()
		script, err := os.ReadFile(path)
		require.NoError(t, err)
		return string(script)
	}
	exec(read("migrations/0301_module_showing_and_hints.down.sql"))

	off, on := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	// Only the rows the statement reads: the foreign keys of the rest are not what is tested.
	exec(`SET session_replication_role = replica`)
	for event, disabled := range map[uuid.UUID]bool{off: true, on: false} {
		set := uuid.Must(uuid.NewV7())
		exec(`INSERT INTO event_configs (event_id, registration, scoreboard_visibility, participants_visibility, created_at, updated_at, hints_disabled)
			VALUES ($1, 0, 0, 0, now(), now(), $2)`, event, disabled)
		exec(`INSERT INTO event_exercises (id, event_id, exercise_id, exercise_version_id, variant_mode, created_at) VALUES ($1, $2, gen_random_uuid(), gen_random_uuid(), 0, now())`, set, event)
		exec(`INSERT INTO event_challenges (id, event_exercise_id, task_id, order_index, points, hints_enabled, published, snapshot, created_at)
			VALUES (gen_random_uuid(), $1, gen_random_uuid(), 0, 100, true, $2, '{}', now())`, set, !disabled)
	}
	exec(read("migrations/0301_module_showing_and_hints.up.sql"))

	enabled := func(event uuid.UUID) (v bool) {
		require.NoError(t, db.Pool.QueryRow(ctx, `SELECT ec.hints_enabled FROM event_challenges ec JOIN event_exercises ee ON ee.id = ec.event_exercise_id WHERE ee.event_id = $1`, event).Scan(&v))
		return v
	}
	require.False(t, enabled(off))
	require.True(t, enabled(on))

	module := func(event uuid.UUID) (mode int16, published bool) {
		require.NoError(t, db.Pool.QueryRow(ctx, `SELECT ee.open_mode, ec.published FROM event_challenges ec JOIN event_exercises ee ON ee.id = ec.event_exercise_id WHERE ee.event_id = $1`, event).Scan(&mode, &published))
		return mode, published
	}
	mode, published := module(off)
	require.EqualValues(t, 4, mode, "nobody had shown it")
	require.True(t, published)
	mode, published = module(on)
	require.EqualValues(t, 0, mode)
	require.True(t, published)
}
