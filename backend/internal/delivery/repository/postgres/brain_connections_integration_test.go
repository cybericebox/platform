package postgres_test

import (
	"context"
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/brainConnectionRepo"
	assistantModel "github.com/cybericebox/platform/backend/internal/model/assistant"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
)

// There is one stored connection: a new one and the mark of a disconnect leave no other row, and a renewal of a
// replaced enrollment changes nothing.
func TestBrainConnections_ReplaceLeavesOneRow(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	repo := brainConnectionRepo.New(db.Queries)
	at := time.Now().UTC().Truncate(time.Microsecond)
	conn := func(endpoint string, at time.Time) assistantModel.Connection {
		return assistantModel.Connection{Endpoint: endpoint, Tenant: "t", CertPEM: "cert", KeyCiphertext: "key", CAPEM: "ca", CertNotAfter: at, CreatedAt: at, UpdatedAt: at}
	}
	rows := func() (n int) {
		require.NoError(t, db.Pool.QueryRow(ctx, `SELECT count(*) FROM brain_connections`).Scan(&n))
		return n
	}

	_, found, err := repo.Current(ctx)
	require.NoError(t, err)
	require.False(t, found)
	stored, err := repo.Create(ctx, conn("a:1", at))
	require.NoError(t, err)
	require.True(t, stored)

	require.NoError(t, repo.Replace(ctx, conn("b:1", at.Add(time.Second))))
	require.NoError(t, repo.Replace(ctx, conn("b:1", at.Add(2*time.Second))))
	require.Equal(t, 1, rows())
	current, _, err := repo.Current(ctx)
	require.NoError(t, err)
	require.Equal(t, "b:1", current.Endpoint)
	require.True(t, current.CreatedAt.Equal(at.Add(2*time.Second)))

	ok, err := repo.SetCertificate(ctx, conn("b:1", at.Add(time.Second)), "old", "old", "old", at, at)
	require.NoError(t, err)
	require.False(t, ok, "the enrollment was replaced")
	ok, err = repo.SetCertificate(ctx, current, "renewed", "key", "ca", at, at.Add(time.Minute))
	require.NoError(t, err)
	require.True(t, ok)

	require.NoError(t, repo.Replace(ctx, assistantModel.Connection{CertNotAfter: at, CreatedAt: at.Add(time.Hour), UpdatedAt: at}))
	require.Equal(t, 1, rows())
	mark, found, err := repo.Current(ctx)
	require.NoError(t, err)
	require.True(t, found)
	require.Empty(t, mark.Endpoint+mark.KeyCiphertext+mark.CertPEM)
}
