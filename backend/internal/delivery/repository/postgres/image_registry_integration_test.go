package postgres_test

import (
	"context"
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/imageRegistryRepo"
	repositoryTools "github.com/cybericebox/platform/backend/internal/delivery/repository/tools"
	imageRegistryModel "github.com/cybericebox/platform/backend/internal/model/imageRegistry"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
)

func TestImageRegistryChecksAreOneRow(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	repo := imageRegistryRepo.New(db.Queries)
	t0 := time.Date(2026, 10, 17, 9, 0, 0, 0, time.UTC)

	_, err := repo.GetChecks(ctx)
	require.True(t, repositoryTools.IsObjectNotFoundError(err), "an empty table is not found: %v", err)
	had, err := repo.DeleteChecks(ctx)
	require.NoError(t, err)
	require.False(t, had)

	ok := imageRegistryModel.Check{State: imageRegistryModel.CheckOK, CheckedAt: t0, AttemptedAt: t0}
	broken := imageRegistryModel.Check{State: imageRegistryModel.CheckBroken, CheckedAt: t0, AttemptedAt: t0, Reason: imageRegistryModel.ReasonUnauthorized}
	for _, want := range []imageRegistryModel.Checks{
		{Registry: "docker.io/acme/platform", Push: ok, Pull: broken},
		{Registry: "ghcr.io/octo/tasks", Push: broken},
	} {
		require.NoError(t, repo.SaveChecks(ctx, want))
		got, getErr := repo.GetChecks(ctx)
		require.NoError(t, getErr)
		require.Equal(t, want, got)
	}
	had, err = repo.DeleteChecks(ctx)
	require.NoError(t, err)
	require.True(t, had)
}

// The registry and its keys are not in the database any more: no table has a column for them.
func TestTheDatabaseKeepsNoRegistryKey(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	var columns int
	require.NoError(t, db.Pool.QueryRow(context.Background(), `SELECT count(*) FROM information_schema.columns
WHERE table_schema = 'public' AND (table_name = 'image_registry_settings' OR (table_name LIKE '%registry%' AND column_name ~ 'token|key|secret|ciphertext'))`).Scan(&columns))
	require.Zero(t, columns)
}
