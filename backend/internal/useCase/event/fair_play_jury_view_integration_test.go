package event_test

import (
	"context"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// The reports a juror lists: an appeal, or a problem a case is tied to; no other problem.
func TestFairPlayReports_AJurorListsNoProblemWithoutACase(t *testing.T) {
	f := newFairPlayFixture(t)
	ctx := context.Background()
	f.send(t, f.captainID, f.staticChallenge, "ICE{wrong}")
	_, err := f.uc.SendFairPlayReport(ctx, f.eventID, f.captainID, event.SendFairPlayReportInput{Kind: "problem", Body: "the machine is down"})
	require.NoError(t, err)
	all, err := f.uc.ListFairPlayReports(ctx, f.eventID, event.FairPlayReportFilter{}, 0)
	require.NoError(t, err)
	require.Len(t, all, 1)
	seen, err := f.uc.ListFairPlayReports(ctx, f.eventID, event.FairPlayReportFilter{JuryView: true}, 0)
	require.NoError(t, err)
	require.Empty(t, seen, "a juror lists a problem report no case is tied to")
	_, err = f.uc.OpenFairPlayCaseFromReport(ctx, f.eventID, all[0].ID, f.ownerID)
	require.NoError(t, err)
	seen, err = f.uc.ListFairPlayReports(ctx, f.eventID, event.FairPlayReportFilter{JuryView: true}, 0)
	require.NoError(t, err)
	require.Len(t, seen, 1)
}
