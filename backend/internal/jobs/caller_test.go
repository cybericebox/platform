package jobsRegistry

import (
	"context"
	"testing"

	"github.com/riverqueue/river/rivertype"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/authz/guard"
	"github.com/cybericebox/platform/backend/internal/authz/rights"
)

func TestAJobIsThePlatformWithNoRights(t *testing.T) {
	middleware := PlatformCaller(guard.New(nil, nil)).(rivertype.WorkerMiddleware)
	err := middleware.Work(context.Background(), &rivertype.JobRow{Kind: "media_gc"}, func(ctx context.Context) error {
		caller, ok := guard.From(ctx)
		require.True(t, ok)
		require.Equal(t, guard.KindPlatform, caller.Kind())
		require.Equal(t, "job:media_gc", caller.Name())
		can, err := guard.Can(ctx, rights.ModuleList, rights.All())
		require.NoError(t, err)
		require.False(t, can)
		return nil
	})
	require.NoError(t, err)
}
