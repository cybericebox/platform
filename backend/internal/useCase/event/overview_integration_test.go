package event_test

import (
	"context"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// Each block of the front page is filled only for who may open its page.
func TestManagerOverviewShowsOnlyWhatTheCallerMayOpen(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()

	nothing, err := f.uc.GetManagerOverview(ctx, f.eventID, event.OverviewRights{})
	require.NoError(t, err)
	require.Equal(t, event.OverviewView{}, nothing)

	all := event.OverviewRights{Participants: true, Teams: true, Modules: true, Showing: true, Organisers: true, Pages: true, Attempts: true, Cases: true, Results: true, Journal: true}
	before, err := f.uc.GetManagerOverview(ctx, f.eventID, all)
	require.NoError(t, err)
	require.Positive(t, *before.Numbers.Modules)
	require.Equal(t, int64(0), *before.Numbers.Solves)
	require.Zero(t, before.Attention.Violations.Count)
	require.Zero(t, before.Attention.Reports.Count)
	require.NotNil(t, before.Top)

	_, err = f.submit("ICE{wrong}")
	require.NoError(t, err)
	after, err := f.uc.GetManagerOverview(ctx, f.eventID, all)
	require.NoError(t, err)
	require.Equal(t, int64(1), *after.Numbers.Answers)
	require.NotEmpty(t, after.Recent)
	require.Equal(t, "wrong_answer", after.Recent[0].Kind)
	require.Equal(t, int64(1), after.Recent[0].Count)
	require.NotEmpty(t, after.NewPeople)

	feed, err := f.uc.GetManagerOverview(ctx, f.eventID, event.OverviewRights{Attempts: true})
	require.NoError(t, err)
	require.Nil(t, feed.Numbers.Participants)
	require.Nil(t, feed.Attention.Violations)
	require.Nil(t, feed.NewPeople)
	require.Nil(t, feed.ResultsSeenByParticipants)
	require.NotNil(t, feed.Numbers.Answers)
}
