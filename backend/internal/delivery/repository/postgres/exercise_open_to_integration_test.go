package postgres_test

import (
	"context"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/exerciseRepo"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
)

// The catalog table filters and orders by the wide recipients a module is open to; a waiting offer is not one.
func TestListExercisesPage_OpenTo(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	repo := exerciseRepo.New(db.Queries)
	author := mustSeedUser(t, db, "open-to@test.test")

	module := func(name string) (uuid.UUID, uuid.UUID) {
		value, err := exerciseModel.NewExercise(name, "", nil, author, itNow)
		require.NoError(t, err)
		value, err = repo.Create(ctx, value)
		require.NoError(t, err)
		version := uuid.Must(uuid.NewV7())
		rtExec(t, db, `INSERT INTO exercise_versions (id, exercise_id, status, variants, created_at, published_at, name, description, tags)
VALUES ($1, $2, 'published', '[]', $3, $3, $4, '', ARRAY[]::text[])`, version, value.ID, itNow, name)
		rtExec(t, db, `UPDATE exercises SET published_version_id = $2 WHERE id = $1`, value.ID, version)
		return value.ID, version
	}
	open, openVersion := module("a open")
	waiting, waitingVersion := module("b waiting")
	require.NoError(t, repo.OpenToAll(ctx, open, openVersion, uuid.NullUUID{}))
	rtExec(t, db, `INSERT INTO exercise_proposals (id, exercise_id, status, note, proposed_at, version_id) VALUES ($1, $2, 0, '', $3, $4)`,
		uuid.Must(uuid.NewV7()), waiting, itNow, waitingVersion)

	list := func(sortDir string, openTo ...string) []uuid.UUID {
		params := exerciseRepo.PageParams{Tags: []string{}, Archived: "exclude", OpenTo: openTo, SortBy: "openTo", SortDir: sortDir, Limit: 10}
		rows, err := repo.ListPage(ctx, params)
		require.NoError(t, err)
		total, err := repo.CountPage(ctx, params)
		require.NoError(t, err)
		require.EqualValues(t, len(rows), total)
		ids := []uuid.UUID{}
		for _, row := range rows {
			ids = append(ids, row.ID)
		}
		return ids
	}
	require.Equal(t, []uuid.UUID{waiting, open}, list("asc"))
	require.Equal(t, []uuid.UUID{open, waiting}, list("desc"))
	require.Equal(t, []uuid.UUID{open}, list("asc", "events"))
	require.Equal(t, []uuid.UUID{waiting}, list("asc", "none"))
	require.Len(t, list("asc", "events", "none"), 2)
}
