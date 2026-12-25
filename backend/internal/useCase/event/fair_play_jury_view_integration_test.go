package event_test

import (
	"context"
	"testing"

	"github.com/stretchr/testify/require"

	fairPlayCaseModel "github.com/cybericebox/platform/backend/internal/model/fairPlayCase"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// A juror who is no organiser reads the timeline of two teams only when a case names both: not of any pair they choose. An
// organiser reads any two teams, as before.
func TestFairPlayTimeline_AJurorReadsOnlyTheTeamsOfACase(t *testing.T) {
	f := newFairPlayFixture(t)
	ctx := context.Background()
	_, err := f.uc.FairPlayTimeline(ctx, f.eventID, f.blueID, f.redID, true)
	require.ErrorIs(t, err, fairPlayCaseModel.ErrFairPlayCaseNotFound.Err(), "the timeline of two teams no case concerns is read")
	_, err = f.uc.FairPlayTimeline(ctx, f.eventID, f.blueID, f.redID, false)
	require.NoError(t, err)

	f.makeForeignFlag(t, "ICE{blue-own-flag-0007}")
	f.send(t, f.redCaptain, f.staticChallenge, "ICE{blue-own-flag-0007}")
	f.scan(t)
	require.Len(t, f.cases(t, event.FairPlayCaseFilter{}), 1)
	_, err = f.uc.FairPlayTimeline(ctx, f.eventID, f.blueID, f.redID, true)
	require.NoError(t, err)
	_, err = f.uc.FairPlayTimeline(ctx, f.eventID, f.redID, f.blueID, true)
	require.NoError(t, err)
}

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

// A pair whose only case was withdrawn no longer opens a timeline for the juror.
func TestFairPlayTimeline_AWithdrawnCaseOpensNothingForAJuror(t *testing.T) {
	f := newFairPlayFixture(t)
	ctx := context.Background()
	f.makeForeignFlag(t, "ICE{blue-own-flag-0008}")
	f.send(t, f.redCaptain, f.staticChallenge, "ICE{blue-own-flag-0008}")
	f.scan(t)
	require.Len(t, f.cases(t, event.FairPlayCaseFilter{}), 1)
	_, err := f.uc.FairPlayTimeline(ctx, f.eventID, f.blueID, f.redID, true)
	require.NoError(t, err)
	_, err = f.db.Pool.Exec(ctx, "UPDATE fair_play_cases SET status = 'withdrawn' WHERE event_id = $1", f.eventID)
	require.NoError(t, err)
	_, err = f.uc.FairPlayTimeline(ctx, f.eventID, f.blueID, f.redID, true)
	require.ErrorIs(t, err, fairPlayCaseModel.ErrFairPlayCaseNotFound.Err())
}
