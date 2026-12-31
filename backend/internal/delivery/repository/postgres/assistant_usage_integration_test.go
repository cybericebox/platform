package postgres_test

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/assistantSaveRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/userRepo"
	userModel "github.com/cybericebox/platform/backend/internal/model/user"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
)

func TestAssistantUsageCountsThePeriodOnly(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	at := time.Date(2026, 10, 10, 12, 0, 0, 0, time.UTC)
	author := userModel.NewIncompleteUser(uuid.Must(uuid.NewV7()), "usage@test.test", at)
	_, err := userRepo.New(db.Queries).Create(ctx, author)
	require.NoError(t, err)
	exec := func(query string, args ...any) {
		t.Helper()
		_, err := db.Pool.Exec(ctx, query, args...)
		require.NoError(t, err)
	}
	exec(`INSERT INTO assistant_sessions (session_id, user_id, endpoint, created_at) VALUES ('in', $1, 'e', $2), ('before', $1, 'e', $3)`, author.ID, at, at.AddDate(0, 0, -5))
	for session, state := range map[string]string{"a": "failed", "b": "failed", "c": "pending"} {
		exec(`INSERT INTO assistant_saves (session_id, author_id, state, failure_code, claimed_at, created_at) VALUES ($1, $2, $3, 70995, $4, $4)`, session, author.ID, state, at)
	}

	got, err := assistantSaveRepo.New(db.Queries).Usage(ctx, at.Add(-time.Hour), at.Add(time.Hour))
	require.NoError(t, err)
	require.EqualValues(t, 1, got.NewChats)
	require.Zero(t, got.Saved)
	require.Len(t, got.NotSaved, 1)
	require.Equal(t, 70995, got.NotSaved[0].Code)
	require.EqualValues(t, 2, got.NotSaved[0].Count)
}
