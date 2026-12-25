package event_test

import (
	"context"
	"sync"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	eventFormModel "github.com/cybericebox/platform/backend/internal/model/eventForm"
	fairPlayCaseModel "github.com/cybericebox/platform/backend/internal/model/fairPlayCase"
	participantModel "github.com/cybericebox/platform/backend/internal/model/participant"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// An organiser who is a member of a team of the case may decide it, revise it and answer its appeal.
func TestFairPlayAnOrganiserOfTheTeamMayDecide(t *testing.T) {
	f := newFairPlayFixture(t)
	ctx := context.Background()
	c := f.openCase(t, "ICE{blue-own-flag-0099}")

	_, err := f.uc.DecideFairPlayCase(ctx, f.eventID, c.ID, event.DecideFairPlayCaseInput{Outcome: fairPlayCaseModel.OutcomeWarning, Reason: "keep to the rules"}, f.redCaptain)
	require.NoError(t, err)
	_, err = f.uc.ReviseFairPlayCase(ctx, f.eventID, c.ID, event.DecideFairPlayCaseInput{Outcome: fairPlayCaseModel.OutcomeNothing, Reason: "a mistake"}, f.redCaptain)
	require.NoError(t, err)
	_, err = f.uc.ReviseFairPlayCase(ctx, f.eventID, c.ID, event.DecideFairPlayCaseInput{Outcome: fairPlayCaseModel.OutcomeWarning, Reason: "it stands"}, f.ownerID)
	require.NoError(t, err)
	appeal, err := f.uc.SendFairPlayReport(ctx, f.eventID, f.redCaptain, event.SendFairPlayReportInput{Kind: "appeal", Body: "it was our own flag"})
	require.NoError(t, err)
	_, err = f.uc.AnswerFairPlayReport(ctx, f.eventID, appeal.ID, "the decision stands", f.captainID, false, true)
	require.NoError(t, err, "a person of the other team of the case answers")
}

// An organiser accepts, returns and waives a requirement of a member of their own team, and their own.
func TestRequirementAnOrganiserOfTheTeamMayDecide(t *testing.T) {
	for _, action := range []event.ReviewAction{event.ReviewAccept, event.ReviewReturn, event.ReviewWaive} {
		f := newFlagAttemptFixture(t)
		ctx := context.Background()
		formID, versionID := f.checkedForm(t, eventFormModel.ReviewOrganiser)
		require.NoError(t, f.answer(formID, versionID))
		_, err := f.db.Pool.Exec(ctx, "INSERT INTO event_participants (event_id, user_id, status, created_at, team_id, team_role) VALUES ($1, $2, $3, now(), $4, 1) ON CONFLICT (event_id, user_id) DO UPDATE SET team_id = $4, team_role = 1", f.eventID, f.ownerID, int16(participantModel.StatusApproved), f.blueID)
		require.NoError(t, err)
		_, err = f.uc.ReviewEventFormDelivery(ctx, f.eventID, formID, f.captainID, action, "reason", f.ownerID)
		require.NoError(t, err, string(action))
	}
}

// "Open a case" from one report pressed by several people at once: every call gets the one case.
func TestFairPlayOpenCaseFromAReportTwiceAtOnce(t *testing.T) {
	f := newFairPlayFixture(t)
	ctx := context.Background()
	report, err := f.uc.SendFairPlayReport(ctx, f.eventID, f.redCaptain, event.SendFairPlayReportInput{Kind: "problem", Body: "x"})
	require.NoError(t, err)
	var wg sync.WaitGroup
	// more calls than the pool has connections: a call that reads on a second connection while it holds the lock would stop them all
	calls := int(f.db.Pool.Config().MaxConns) + 4
	errs := make([]error, calls)
	ids := make([]string, calls)
	for i := range errs {
		wg.Add(1)
		go func() {
			defer wg.Done()
			opened, openErr := f.uc.OpenFairPlayCaseFromReport(ctx, f.eventID, report.ID, f.ownerID)
			errs[i], ids[i] = openErr, opened.ID.String()
		}()
	}
	wg.Wait()
	for i := range errs {
		require.NoError(t, errs[i])
		require.Equal(t, ids[0], ids[i], "one case for every call")
	}
	require.Len(t, f.cases(t, event.FairPlayCaseFilter{}), 1)
}

// A decision takes the lock of the team before it counts the decisions in force: a decision of another case about the same team that is still
// being written is waited for, so a revision never lifts a standing another decision has just put (or leaves one nobody holds).
func TestFairPlayDecisionWaitsForAnotherDecisionAboutTheSameTeam(t *testing.T) {
	f := newFairPlayFixture(t)
	ctx := context.Background()
	// two cases stand on one suspension: revising one only counts the other and writes nothing to the team, unless it took the lock first
	var ids []uuid.UUID
	for _, body := range []string{"one", "two"} {
		report, err := f.uc.SendFairPlayReport(ctx, f.eventID, f.redCaptain, event.SendFairPlayReportInput{Kind: "problem", Body: body})
		require.NoError(t, err)
		opened, err := f.uc.OpenFairPlayCaseFromReport(ctx, f.eventID, report.ID, f.ownerID)
		require.NoError(t, err)
		_, err = f.uc.DecideFairPlayCase(ctx, f.eventID, opened.ID, event.DecideFairPlayCaseInput{Outcome: fairPlayCaseModel.OutcomeTeamSuspended, Reason: "x", TeamID: f.redID}, f.ownerID)
		require.NoError(t, err)
		ids = append(ids, opened.ID)
	}

	inFlight, err := f.db.Pool.Begin(ctx) // the other decision, not committed yet
	require.NoError(t, err)
	defer func() { _ = inFlight.Rollback(ctx) }()
	_, err = inFlight.Exec(ctx, "UPDATE event_teams SET updated_at = updated_at WHERE id = $1", f.redID)
	require.NoError(t, err)

	done := make(chan error, 1)
	go func() {
		_, revErr := f.uc.ReviseFairPlayCase(ctx, f.eventID, ids[0], event.DecideFairPlayCaseInput{Outcome: fairPlayCaseModel.OutcomeNothing, Reason: "mistake"}, f.ownerID)
		done <- revErr
	}()
	select {
	case got := <-done:
		t.Fatalf("the revision did not wait for the decision in flight: %v", got)
	case <-time.After(500 * time.Millisecond):
	}
	require.NoError(t, inFlight.Commit(ctx))
	select {
	case got := <-done:
		require.NoError(t, got)
	case <-time.After(10 * time.Second):
		t.Fatal("the revision never finished")
	}
}
