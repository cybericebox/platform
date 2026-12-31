package postgres_test

import (
	"context"
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/assistantUsageRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	assistantModel "github.com/cybericebox/platform/backend/internal/model/assistant"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
)

// The sums of the models grow with each read, and only a read from where the mark stands counts.
func TestAssistantModelUsage_SumsAndMark(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	repo := assistantUsageRepo.New(db.Queries, postgres.NewUnitOfWorker[assistantUsageRepo.Queries](postgres.NewUoWFactory(db.Pool)))

	_, found, err := repo.Mark(ctx)
	require.NoError(t, err)
	require.False(t, found)

	day := time.Date(2026, 9, 29, 0, 0, 0, 0, time.UTC)
	batch := assistantModel.ModelUsageBatch{
		Usage: map[assistantModel.ModelUsageKey]assistantModel.ModelUsage{{Day: day, Endpoint: "https://m.example.org", RoleKey: "first", Model: "big"}: {
			Calls: 2, InputTokens: 10, CachedInputTokens: 4, OutputTokens: 3, Cost: 1.5, CostedCalls: 1, UnpricedInputTokens: 5}},
		Gaps: []time.Time{day},
	}
	first := assistantModel.ModelUsageMark{Source: "a", Mark: "1", ReadAt: day}
	second := assistantModel.ModelUsageMark{Source: "a", Mark: "2", ReadAt: day.Add(time.Hour)}
	require.NoError(t, repo.Add(ctx, assistantModel.ModelUsageMark{}, first, batch))
	require.NoError(t, repo.Add(ctx, first, second, batch))
	require.NoError(t, repo.Add(ctx, first, second, batch), "another reader of the same events")

	mark, found, err := repo.Mark(ctx)
	require.NoError(t, err)
	require.True(t, found)
	require.Equal(t, "2", mark.Mark)

	rows, incomplete, err := repo.Sum(ctx, day, day.AddDate(0, 0, 1))
	require.NoError(t, err)
	require.True(t, incomplete)
	require.Len(t, rows, 1)
	require.Equal(t, assistantModel.ModelUsage{Calls: 4, InputTokens: 20, CachedInputTokens: 8, OutputTokens: 6, Cost: 3, CostedCalls: 2}, rows[0].ModelUsage)

	rows, incomplete, err = repo.Sum(ctx, day.AddDate(0, 0, 1), day.AddDate(0, 0, 2))
	require.NoError(t, err)
	require.False(t, incomplete)
	require.Empty(t, rows)
}
