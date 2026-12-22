package event_test

import (
	"context"
	"sync"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	eventFormModel "github.com/cybericebox/backend/internal/model/eventForm"
	fairPlayCaseModel "github.com/cybericebox/backend/internal/model/fairPlayCase"
	participantModel "github.com/cybericebox/backend/internal/model/participant"
	"github.com/cybericebox/backend/internal/useCase/event"
)

// Nobody decides, revises or answers the appeal of a case of a team they are (or were in this event) a member of.
func TestFairPlayNobodyJudgesTheirOwnTeam(t *testing.T) {
	f := newFairPlayFixture(t)
	ctx := context.Background()
	c := f.openCase(t, "ICE{blue-own-flag-0099}")
	nothing := event.DecideFairPlayCaseInput{Outcome: fairPlayCaseModel.OutcomeNothing}

	_, err := f.uc.DecideFairPlayCase(ctx, f.eventID, c.ID, nothing, f.redCaptain)
	require.ErrorIs(t, err, fairPlayCaseModel.ErrFairPlayOwnTeam.Err(), "a member of a team of the case")
	_, err = f.uc.DecideFairPlayCase(ctx, f.eventID, c.ID, nothing, f.captainID)
	require.ErrorIs(t, err, fairPlayCaseModel.ErrFairPlayOwnTeam.Err(), "the team whose flag it was is a team of the case too")
	// a former member (left the team, still has answers sent for it) is refused as well
	_, err = f.db.Pool.Exec(ctx, "UPDATE event_participants SET team_id = NULL, team_role = NULL WHERE event_id = $1 AND user_id = $2", f.eventID, f.redCaptain)
	require.NoError(t, err)
	_, err = f.uc.DecideFairPlayCase(ctx, f.eventID, c.ID, nothing, f.redCaptain)
	require.ErrorIs(t, err, fairPlayCaseModel.ErrFairPlayOwnTeam.Err(), "was a member")

	decided, err := f.uc.DecideFairPlayCase(ctx, f.eventID, c.ID, event.DecideFairPlayCaseInput{Outcome: fairPlayCaseModel.OutcomeWarning, Reason: "keep to the rules"}, f.ownerID)
	require.NoError(t, err, "the owner is not in the team")
	require.Equal(t, "decided", decided.Status)
	_, err = f.uc.ReviseFairPlayCase(ctx, f.eventID, c.ID, event.DecideFairPlayCaseInput{Outcome: fairPlayCaseModel.OutcomeNothing, Reason: "it was mine"}, f.redCaptain)
	require.ErrorIs(t, err, fairPlayCaseModel.ErrFairPlayOwnTeam.Err(), "nor revises it")

	// the appeal of the team is answered by someone who is not in it
	_, err = f.db.Pool.Exec(ctx, "UPDATE event_participants SET team_id = $3, team_role = 0 WHERE event_id = $1 AND user_id = $2", f.eventID, f.redCaptain, f.redID)
	require.NoError(t, err)
	appeal, err := f.uc.SendFairPlayReport(ctx, f.eventID, f.redCaptain, event.SendFairPlayReportInput{Kind: "appeal", Body: "it was our own flag"})
	require.NoError(t, err)
	_, err = f.uc.AnswerFairPlayReport(ctx, f.eventID, appeal.ID, "looked again", f.redCaptain, false, true)
	require.ErrorIs(t, err, fairPlayCaseModel.ErrFairPlayOwnTeam.Err())
	_, err = f.uc.AnswerFairPlayReport(ctx, f.eventID, appeal.ID, "looked again", f.captainID, false, true)
	require.ErrorIs(t, err, fairPlayCaseModel.ErrFairPlayOwnTeam.Err(), "a team of the case")
	_, err = f.uc.AnswerFairPlayReport(ctx, f.eventID, appeal.ID, "the decision stands", f.ownerID, false, true)
	require.NoError(t, err)
}

// Nobody accepts, returns or waives their own requirement (the owner included when they sit in the team).
func TestRequirementNobodyDecidesOnTheirOwn(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	formID, versionID := f.checkedForm(t, eventFormModel.ReviewOrganiser)
	require.NoError(t, f.answer(formID, versionID))
	for _, action := range []event.ReviewAction{event.ReviewAccept, event.ReviewReturn, event.ReviewWaive} {
		_, err := f.uc.ReviewEventFormDelivery(ctx, f.eventID, formID, f.captainID, action, "reason", f.captainID)
		require.ErrorIs(t, err, participantModel.ErrEventFormReviewOwn.Err(), string(action))
	}
	// a reviewer who sits in the same team does not decide on it either
	var teamID, mate = f.blueID, f.ownerID
	_, err := f.db.Pool.Exec(ctx, "INSERT INTO event_participants (event_id, user_id, status, created_at, team_id, team_role) VALUES ($1, $2, $3, now(), $4, 1) ON CONFLICT (event_id, user_id) DO UPDATE SET team_id = $4, team_role = 1", f.eventID, mate, int16(participantModel.StatusApproved), teamID)
	require.NoError(t, err)
	_, err = f.uc.ReviewEventFormDelivery(ctx, f.eventID, formID, f.captainID, event.ReviewAccept, "", mate)
	require.ErrorIs(t, err, participantModel.ErrEventFormReviewOwn.Err(), "the reviewer is in the team of the person")
	_, err = f.db.Pool.Exec(ctx, "UPDATE event_participants SET team_id = NULL, team_role = NULL WHERE event_id = $1 AND user_id = $2", f.eventID, mate)
	require.NoError(t, err)
	_, err = f.uc.ReviewEventFormDelivery(ctx, f.eventID, formID, f.captainID, event.ReviewAccept, "", mate)
	require.NoError(t, err, "somebody else decides")
}

// "Open a case" from one report pressed by several people at once: every call gets the one case.
func TestFairPlayOpenCaseFromAReportTwiceAtOnce(t *testing.T) {
	f := newFairPlayFixture(t)
	ctx := context.Background()
	report, err := f.uc.SendFairPlayReport(ctx, f.eventID, f.redCaptain, event.SendFairPlayReportInput{Kind: "problem", Body: "x"})
	require.NoError(t, err)
	var wg sync.WaitGroup
	errs := make([]error, 8)
	ids := make([]string, 8)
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
