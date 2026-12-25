package postgres_test

import (
	"context"
	"os"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/exerciseRepo"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
)

// Migration 0321 turns the six difficulty levels into five: "trivial" joins "elementary", "insane" becomes "expert",
// in the stored tasks and in the points table of an event. Stored points of tasks are not touched.
func TestMigration0321FiveDifficultyLevels(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	run := func(path string) {
		t.Helper()
		script, err := os.ReadFile(path)
		require.NoError(t, err)
		_, err = db.Pool.Exec(ctx, string(script))
		require.NoError(t, err)
	}
	run("migrations/0321_five_difficulty_levels.down.sql")

	ex := mustCreateExercise(t, exerciseRepo.New(db.Queries), "Levels")
	version := uuid.Must(uuid.NewV7())
	_, err := db.Pool.Exec(ctx,
		`INSERT INTO exercise_versions(id,exercise_id,status,variants,created_at,name,description,tags) VALUES($1,$2,'checkpoint',$3::jsonb,$4,'n','',ARRAY[]::text[])`,
		version, ex.ID, `[{"tasks":[{"name":"a","difficulty":"trivial"},{"name":"b \"difficulty\": \"insane\"","difficulty":"insane"}]}]`, itNow)
	require.NoError(t, err)
	event := mustSeedEventForParticipants(t, db, "levels")
	rtExec(t, db, `UPDATE events SET points_by_difficulty =
		'{"elementary": 50, "trivial": 90, "easy": 200, "medium": 300, "hard": 500, "insane": 900}' WHERE id = $1`, event.ID)

	run("migrations/0321_five_difficulty_levels.up.sql")

	var levels, name, table string
	var average float64
	require.NoError(t, db.Pool.QueryRow(ctx,
		`SELECT (variants -> 0 -> 'tasks' -> 0 ->> 'difficulty') || ',' || (variants -> 0 -> 'tasks' -> 1 ->> 'difficulty'),
		        variants -> 0 -> 'tasks' -> 1 ->> 'name', avg_difficulty::float8 FROM exercise_versions WHERE id = $1`,
		version).Scan(&levels, &name, &average))
	require.Equal(t, "elementary,expert", levels)
	require.Equal(t, `b "difficulty": "insane"`, name, "text of a task is left as it is")
	require.InDelta(t, 3.0, average, 0.001)
	require.NoError(t, db.Pool.QueryRow(ctx, `SELECT points_by_difficulty::text FROM events WHERE id = $1`, event.ID).Scan(&table))
	require.JSONEq(t, `{"elementary": 90, "easy": 200, "medium": 300, "hard": 500, "expert": 900}`, table)
}
