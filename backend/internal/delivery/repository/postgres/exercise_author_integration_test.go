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

// The author shown, filtered by and counted is who owns the module now; who created it stays history.
func TestCatalogAuthorFollowsTheOwnershipOfTheModule(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	repo := exerciseRepo.New(db.Queries)
	first, second := mustSeedUser(t, db, "first-author@test.test"), mustSeedUser(t, db, "second-author@test.test")
	rtExec(t, db, `UPDATE users SET first_name = 'First' WHERE id = $1`, first)
	rtExec(t, db, `UPDATE users SET first_name = 'Second' WHERE id = $1`, second)
	value, err := exerciseModel.NewExercise("Handed over", "", nil, first, itNow)
	require.NoError(t, err)
	value, err = repo.Create(ctx, value)
	require.NoError(t, err)

	by := func(person uuid.UUID) []exerciseRepo.Listed {
		rows, err := repo.ListPage(ctx, exerciseRepo.PageParams{Tags: []string{}, AuthorIDs: []uuid.UUID{person}, Archived: "exclude", SortBy: "author", SortDir: "asc", Limit: 10})
		require.NoError(t, err)
		return rows
	}
	authors := func() (names []string) {
		list, err := repo.ListAuthors(ctx, "", nil, uuid.NullUUID{}, 10)
		require.NoError(t, err)
		for _, a := range list {
			names = append(names, a.Name)
		}
		return names
	}
	require.Len(t, by(first), 1)

	rtExec(t, db, `UPDATE module_access_grants SET subject_id = $2 WHERE exercise_id = $1 AND role_key = 'module_owner'`, value.ID, second)
	require.Empty(t, by(first))
	rows := by(second)
	require.Len(t, rows, 1)
	require.Equal(t, "Second", rows[0].AuthorName)
	require.Equal(t, uuid.NullUUID{UUID: second, Valid: true}, rows[0].AuthorID)
	require.Equal(t, []string{"Second"}, authors())
	owners, err := repo.AuthorsOf(ctx, []uuid.UUID{value.ID})
	require.NoError(t, err)
	require.Equal(t, second, owners[value.ID])

	// A module left without an author names nobody.
	rtExec(t, db, `DELETE FROM module_access_grants WHERE exercise_id = $1`, value.ID)
	all, err := repo.ListPage(ctx, exerciseRepo.PageParams{Tags: []string{}, Archived: "exclude", SortBy: "name", SortDir: "asc", Limit: 10})
	require.NoError(t, err)
	require.Len(t, all, 1)
	require.Empty(t, all[0].AuthorName)
	require.False(t, all[0].AuthorID.Valid)
	require.Empty(t, authors())
}
