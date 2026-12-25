package postgres_test

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/assistantSessionRepo"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
)

// A chat session is found by its author only, cannot be taken over by its id, and leaves with the account.
func TestAssistantSessions_BelongToTheirAuthor(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	repo := assistantSessionRepo.New(db.Queries)
	at := time.Now().UTC().Truncate(time.Microsecond)
	author, other := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	for _, id := range []uuid.UUID{author, other} {
		_, err := db.Pool.Exec(ctx, `INSERT INTO users (id, email, role, status) VALUES ($1, $2, 'user', 'active')`, id, id.String()+"@example.test")
		require.NoError(t, err)
	}

	require.NoError(t, repo.Create(ctx, author, "s1", "a:1", at, at.Add(-time.Hour)))
	endpoint, found, err := repo.Endpoint(ctx, author, "s1")
	require.NoError(t, err)
	require.True(t, found)
	require.Equal(t, "a:1", endpoint)

	_, found, err = repo.Endpoint(ctx, other, "s1")
	require.NoError(t, err)
	require.False(t, found, "somebody else's session")
	require.Error(t, repo.Create(ctx, other, "s1", "b:1", at, at.Add(-time.Hour)), "the id is taken")
	endpoint, _, err = repo.Endpoint(ctx, author, "s1")
	require.NoError(t, err)
	require.Equal(t, "a:1", endpoint)

	_, err = db.Pool.Exec(ctx, `DELETE FROM users WHERE id = $1`, author)
	require.NoError(t, err)
	_, found, err = repo.Endpoint(ctx, author, "s1")
	require.NoError(t, err)
	require.False(t, found)
}
