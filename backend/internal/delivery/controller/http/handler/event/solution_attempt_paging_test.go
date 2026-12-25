package event

import (
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/require"

	eventUseCase "github.com/cybericebox/platform/backend/internal/useCase/event"
)

func TestSolutionAttemptsPagingAcceptsOnlyTheListedSorts(t *testing.T) {
	read := func(query string) (eventUseCase.ListSolutionAttemptsFilter, error) {
		ctx, _ := gin.CreateTestContext(httptest.NewRecorder())
		ctx.Request = httptest.NewRequest("GET", "/?"+query, nil)
		var filter eventUseCase.ListSolutionAttemptsFilter
		err := solutionAttemptsPaging(ctx, &filter)
		return filter, err
	}
	filter, err := read("sortBy=points&sortDir=asc&pageSize=10&cursor=b3BhcXVl")
	require.NoError(t, err)
	require.Equal(t, eventUseCase.ListSolutionAttemptsFilter{PageSize: 10, SortBy: "points", SortCursor: "b3BhcXVl"}, filter)
	filter, err = read("sortBy=time")
	require.NoError(t, err)
	require.True(t, filter.SortDesc, "descending unless asked")
	for _, query := range []string{"sortBy=answer", "sortBy=time%3Bdrop", "sortBy=time&sortDir=up", "sortDir=asc", "sortBy=time&pageSize=0", "sortBy=time&pageSize=100000", "cursor=b3BhcXVl"} {
		_, err = read(query)
		require.Error(t, err, query)
	}
}
