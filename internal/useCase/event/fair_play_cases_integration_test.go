package event_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	challengeAttempt "github.com/cybericebox/backend/internal/model/challengeAttempt"
	fairPlayCaseModel "github.com/cybericebox/backend/internal/model/fairPlayCase"
	participantModel "github.com/cybericebox/backend/internal/model/participant"
	"github.com/cybericebox/backend/internal/useCase/event"
)

type fairPlayFixture struct {
	*flagAttemptFixture
	redCaptain uuid.UUID
}

func newFairPlayFixture(t *testing.T) *fairPlayFixture {
	t.Helper()
	f := &fairPlayFixture{flagAttemptFixture: newFlagAttemptFixture(t)}
	ctx := context.Background()
	prev := challengeAttempt.ChallengeRateLimit
	challengeAttempt.ChallengeRateLimit = challengeAttempt.RateLimit{Attempts: 1000, Window: time.Second}
	t.Cleanup(func() { challengeAttempt.ChallengeRateLimit = prev })
	require.NoError(t, f.db.Pool.QueryRow(ctx, "SELECT captain_id FROM event_teams WHERE id = $1", f.redID).Scan(&f.redCaptain))
	_, err := f.db.Pool.Exec(ctx, "INSERT INTO event_participants (event_id, user_id, status, created_at, team_id, team_role) VALUES ($1, $2, $3, now(), $4, 0)",
		f.eventID, f.redCaptain, int16(participantModel.StatusApproved), f.redID)
	require.NoError(t, err)
	return f
}

func (f *fairPlayFixture) send(t *testing.T, who uuid.UUID, challenge uuid.UUID, answer string) {
	t.Helper()
	_, err := f.uc.SubmitChallenge(context.Background(), f.eventID, who, challenge, event.SubmitChallengeInput{Answer: answer, IdempotencyKey: uuid.Must(uuid.NewV7()), ReceivedAt: time.Now()})
	require.NoError(t, err)
}

func (f *fairPlayFixture) cases(t *testing.T, filter event.FairPlayCaseFilter) []event.FairPlayCaseView {
	t.Helper()
	items, err := f.uc.ListFairPlayCases(context.Background(), f.eventID, filter, 0)
	require.NoError(t, err)
	return items
}

func (f *fairPlayFixture) scan(t *testing.T) {
	t.Helper()
	// a scan is skipped for an event whose attempts did not change: forget the last one
	_, err := f.db.Pool.Exec(context.Background(), "DELETE FROM fair_play_case_scans WHERE event_id = $1", f.eventID)
	require.NoError(t, err)
	require.NoError(t, f.uc.ScanFairPlayCases(context.Background()))
}

// A flag that belongs to another team opens a case only when no one can guess the flag: a fixed flag or a short template is
// shared by chance and says nothing.
func TestFairPlayForeignFlagNeedsAFlagNoOneCanGuess(t *testing.T) {
	f := newFairPlayFixture(t)
	ctx := context.Background()
	f.send(t, f.captainID, f.staticChallenge, "ICE{wrong}")
	_, err := f.db.Pool.Exec(ctx, "UPDATE team_challenges SET expected_flag = 'ICE{blue-own-flag-0001}' WHERE event_team_id = $1 AND event_challenge_id = $2", f.blueID, f.staticChallenge)
	require.NoError(t, err)
	f.send(t, f.redCaptain, f.staticChallenge, "ICE{blue-own-flag-0001}")

	f.scan(t)
	require.Empty(t, f.cases(t, event.FairPlayCaseFilter{}), "the flag is one fixed value of the task: a guess, not a proof")

	// the task now draws its flag at random (no values): the same submission is a case
	_, err = f.db.Pool.Exec(ctx, "UPDATE exercise_versions SET variants = jsonb_set(variants, '{0,tasks,0,check,answer,values}', '[]'::jsonb)")
	require.NoError(t, err)
	f.scan(t)
	items := f.cases(t, event.FairPlayCaseFilter{})
	require.Len(t, items, 1)
	require.Equal(t, "foreign_flag", items[0].Rule)
	require.Equal(t, "strong", items[0].Level)
	require.Equal(t, "open", items[0].Status)
	f.scan(t)
	require.Len(t, f.cases(t, event.FairPlayCaseFilter{}), 1, "a second pass does not open it again")

	detail, err := f.uc.GetFairPlayCase(ctx, f.eventID, items[0].ID)
	require.NoError(t, err)
	require.Len(t, detail.Facts, 1)
	require.NotContains(t, string(detail.Facts[0].Payload), "blue-own-flag", "the flag itself is not copied into the case")
	require.Empty(t, detail.TeamMessage, "the engine tells the team nothing")
	require.Nil(t, detail.Outcome)

	// the jury decides
	_, err = f.uc.DecideFairPlayCase(ctx, f.eventID, items[0].ID, event.DecideFairPlayCaseInput{Outcome: fairPlayCaseModel.OutcomeWarning}, f.ownerID)
	require.ErrorIs(t, err, fairPlayCaseModel.ErrFairPlayReasonInvalid.Err(), "a warning needs a reason")
	_, err = f.uc.DecideFairPlayCase(ctx, f.eventID, items[0].ID, event.DecideFairPlayCaseInput{Outcome: fairPlayCaseModel.OutcomeTeamExcluded, Reason: "x"}, f.ownerID)
	require.ErrorIs(t, err, fairPlayCaseModel.ErrFairPlayOutcomeUnavailable.Err(), "not applied by the platform yet")
	_, err = f.uc.DecideFairPlayCase(ctx, f.eventID, items[0].ID, event.DecideFairPlayCaseInput{Outcome: fairPlayCaseModel.OutcomeAnswerAnnulled, Reason: "x"}, f.ownerID)
	require.ErrorIs(t, err, fairPlayCaseModel.ErrFairPlayTargetInvalid.Err())
	done, err := f.uc.DecideFairPlayCase(ctx, f.eventID, items[0].ID, event.DecideFairPlayCaseInput{Outcome: fairPlayCaseModel.OutcomeWarning, Reason: " keep to the rules "}, f.ownerID)
	require.NoError(t, err)
	require.Equal(t, "decided", done.Status)
	require.Equal(t, "keep to the rules", done.Reason)
	require.NotEmpty(t, done.TeamMessage)
	require.NotContains(t, done.TeamMessage, "flag")
	_, err = f.uc.DecideFairPlayCase(ctx, f.eventID, items[0].ID, event.DecideFairPlayCaseInput{Outcome: fairPlayCaseModel.OutcomeNothing}, f.ownerID)
	require.ErrorIs(t, err, fairPlayCaseModel.ErrFairPlayCaseDecided.Err())

	entries := f.journal(t, event.JournalFilter{Action: "cases.decided"})
	require.Len(t, entries, 1)
	require.Equal(t, "keep to the rules", entries[0].Reason)

	// a decided case is left as it is by the next pass
	f.scan(t)
	require.Equal(t, "decided", f.cases(t, event.FairPlayCaseFilter{})[0].Status)
	require.Empty(t, f.cases(t, event.FairPlayCaseFilter{Status: "open"}))
}

// Annulling the answer is part of the decision: the solve goes and the decision is recorded together.
func TestFairPlayDecisionAnnulsTheAnswerInOneTransaction(t *testing.T) {
	f := newFairPlayFixture(t)
	ctx := context.Background()
	f.send(t, f.captainID, f.staticChallenge, "ICE{wrong}")
	_, err := f.db.Pool.Exec(ctx, "UPDATE team_challenges SET expected_flag = 'ICE{blue-own-flag-0002}' WHERE event_team_id = $1 AND event_challenge_id = $2", f.blueID, f.staticChallenge)
	require.NoError(t, err)
	f.send(t, f.captainID, f.staticChallenge, "ICE{blue-own-flag-0002}")
	require.Equal(t, 1, f.count(t, "SELECT count(*) FROM team_challenge_solves s JOIN team_challenges tc ON tc.id = s.team_challenge_id WHERE tc.event_team_id = $1", f.blueID))
	f.send(t, f.redCaptain, f.staticChallenge, "ICE{blue-own-flag-0002}")
	_, err = f.db.Pool.Exec(ctx, "UPDATE exercise_versions SET variants = jsonb_set(variants, '{0,tasks,0,check,answer,values}', '[]'::jsonb)")
	require.NoError(t, err)
	f.scan(t)
	items := f.cases(t, event.FairPlayCaseFilter{})
	require.Len(t, items, 1)

	// a team outside the case is refused
	_, err = f.uc.DecideFairPlayCase(ctx, f.eventID, items[0].ID, event.DecideFairPlayCaseInput{Outcome: fairPlayCaseModel.OutcomeAnswerAnnulled, Reason: "x", TeamID: f.smallID, ChallengeID: f.staticChallenge}, f.ownerID)
	require.ErrorIs(t, err, fairPlayCaseModel.ErrFairPlayTargetInvalid.Err())
	// the decision fails after the annulment would have run: nothing is applied and the case stays open
	_, err = f.uc.DecideFairPlayCase(ctx, f.eventID, items[0].ID, event.DecideFairPlayCaseInput{Outcome: fairPlayCaseModel.OutcomeAnswerAnnulled, Reason: "x", TeamID: f.redID, ChallengeID: f.staticChallenge}, f.ownerID)
	require.Error(t, err, "Red has no accepted answer to annul")
	require.Equal(t, "open", f.cases(t, event.FairPlayCaseFilter{})[0].Status)

	done, err := f.uc.DecideFairPlayCase(ctx, f.eventID, items[0].ID, event.DecideFairPlayCaseInput{Outcome: fairPlayCaseModel.OutcomeAnswerAnnulled, Reason: "the flag was handed over", TeamID: f.blueID, ChallengeID: f.staticChallenge}, f.ownerID)
	require.NoError(t, err)
	require.Equal(t, "decided", done.Status)
	require.Equal(t, 0, f.count(t, "SELECT count(*) FROM team_challenge_solves s JOIN team_challenges tc ON tc.id = s.team_challenge_id WHERE tc.event_team_id = $1", f.blueID), "the solve is gone")
	require.Len(t, f.journal(t, event.JournalFilter{Action: "attempts.solve_annulled"}), 1)
	require.Len(t, f.journal(t, event.JournalFilter{Action: "cases.decided"}), 1)
}

// The same two teams sending the same rare wrong value to three tasks is a case "to check"; two tasks are not.
func TestFairPlayRareWrongNeedsThreeTasks(t *testing.T) {
	f := newFairPlayFixture(t)
	second, third := f.attach(t, false), f.attach(t, false)
	_, err := f.db.Pool.Exec(context.Background(), "UPDATE events SET infrastructure_allowed = false WHERE id = $1", f.eventID)
	require.NoError(t, err)
	require.NoError(t, f.uc.ReconcileEventStands(context.Background()))
	for i, challenge := range []uuid.UUID{f.staticChallenge, second} {
		value := []string{"ICE{decoy-one}", "ICE{decoy-two}"}[i]
		f.send(t, f.captainID, challenge, value)
		f.send(t, f.redCaptain, challenge, value)
	}
	f.scan(t)
	require.Empty(t, f.cases(t, event.FairPlayCaseFilter{}), "two tasks are not enough")
	f.send(t, f.captainID, third, "ICE{decoy-three}")
	f.send(t, f.redCaptain, third, " ICE{Decoy-Three} ")
	f.scan(t)
	items := f.cases(t, event.FairPlayCaseFilter{})
	require.Len(t, items, 1)
	require.Equal(t, "rare_wrong", items[0].Rule)
	require.Equal(t, "check", items[0].Level, "worth a look, never a proof")
	require.Len(t, items[0].Teams, 2)
	require.Equal(t, 3, items[0].FactCount)

	only := f.cases(t, event.FairPlayCaseFilter{TeamID: f.blueID})
	require.Len(t, only, 1)
	require.Empty(t, f.cases(t, event.FairPlayCaseFilter{TeamID: f.smallID}))

	// the page puts the two teams side by side
	rows, err := f.uc.FairPlayTimeline(context.Background(), f.eventID, f.blueID, f.redID)
	require.NoError(t, err)
	require.NotNil(t, rows)
	_, err = f.uc.FairPlayTimeline(context.Background(), f.eventID, f.blueID, uuid.Must(uuid.NewV7()))
	require.Error(t, err, "a team of another event or none is refused")
	require.False(t, errors.Is(err, nil))
}
