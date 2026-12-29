package event_test

import (
	"context"
	"strings"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/golang-migrate/migrate/v4"
	migratepgx "github.com/golang-migrate/migrate/v4/database/pgx/v5"
	_ "github.com/golang-migrate/migrate/v4/source/file"
	"github.com/jackc/pgx/v5/stdlib"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventAnalyticsRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	challengeAttempt "github.com/cybericebox/platform/backend/internal/model/challengeAttempt"
	eventTeamModel "github.com/cybericebox/platform/backend/internal/model/eventTeam"
	fairPlayCaseModel "github.com/cybericebox/platform/backend/internal/model/fairPlayCase"
	participantModel "github.com/cybericebox/platform/backend/internal/model/participant"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
	"github.com/cybericebox/platform/backend/internal/useCase/eventAnalytics"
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

// makeForeignFlag gives Blue's task a flag of its own (the fixture's task has one shared value) and the task a random flag.
func (f *fairPlayFixture) makeForeignFlag(t *testing.T, value string) {
	t.Helper()
	ctx := context.Background()
	f.send(t, f.captainID, f.staticChallenge, "ICE{wrong}")
	_, err := f.db.Pool.Exec(ctx, "UPDATE team_challenges SET expected_flag = $3 WHERE event_team_id = $1 AND event_challenge_id = $2", f.blueID, f.staticChallenge, value)
	require.NoError(t, err)
	_, err = f.db.Pool.Exec(ctx, "UPDATE exercise_versions SET variants = jsonb_set(variants, '{0,tasks,0,check,answer,values}', '[]'::jsonb)")
	require.NoError(t, err)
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
	readiness, err := f.uc.GetEventReadiness(ctx, f.eventID)
	require.NoError(t, err)
	require.NotEmpty(t, readiness.ShortFlags, "the organiser is told which sets the rule cannot judge")

	// the task now draws its flag at random (no values): the same submission is a case
	_, err = f.db.Pool.Exec(ctx, "UPDATE exercise_versions SET variants = jsonb_set(variants, '{0,tasks,0,check,answer,values}', '[]'::jsonb)")
	require.NoError(t, err)
	readiness, err = f.uc.GetEventReadiness(ctx, f.eventID)
	require.NoError(t, err)
	require.Empty(t, readiness.ShortFlags, "a random flag is judged")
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
	_, err = f.uc.DecideFairPlayCase(ctx, f.eventID, items[0].ID, event.DecideFairPlayCaseInput{Outcome: fairPlayCaseModel.Outcome(9), Reason: "x"}, f.ownerID)
	require.ErrorIs(t, err, fairPlayCaseModel.ErrFairPlayOutcomeUnavailable.Err(), "not one of the six")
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

	entries := f.journal(t, event.JournalFilter{Actions: []string{"cases.decided"}})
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
	require.Len(t, f.journal(t, event.JournalFilter{Actions: []string{"attempts.solve_annulled"}}), 1)
	require.Len(t, f.journal(t, event.JournalFilter{Actions: []string{"cases.decided"}}), 1)
}

// A key is opened once: after the jury decides, a new fact about the same team and task opens nothing and changes nothing.
func TestFairPlayDecidedCaseIsNotReopened(t *testing.T) {
	f := newFairPlayFixture(t)
	ctx := context.Background()
	f.makeForeignFlag(t, "ICE{blue-own-flag-0003}")
	f.send(t, f.redCaptain, f.staticChallenge, "ICE{blue-own-flag-0003}")
	f.scan(t)
	first := f.cases(t, event.FairPlayCaseFilter{})
	require.Len(t, first, 1)
	require.Len(t, f.cases(t, event.FairPlayCaseFilter{TeamID: f.blueID}), 1)
	require.Empty(t, f.cases(t, event.FairPlayCaseFilter{TeamID: f.smallID}))
	_, err := f.uc.DecideFairPlayCase(ctx, f.eventID, first[0].ID, event.DecideFairPlayCaseInput{Outcome: fairPlayCaseModel.OutcomeNothing}, f.ownerID)
	require.NoError(t, err)

	f.send(t, f.redCaptain, f.staticChallenge, "ICE{blue-own-flag-0003}")
	f.scan(t)
	items := f.cases(t, event.FairPlayCaseFilter{})
	require.Len(t, items, 1)
	require.Equal(t, first[0].ID, items[0].ID)
	require.Equal(t, "decided", items[0].Status)
	require.Equal(t, 1, items[0].FactCount, "the decided case keeps its own facts")
}

// A task solved without ever being opened is one case of the team and task.
func TestFairPlaySolveWithoutWorkOpensOneCase(t *testing.T) {
	f := newFairPlayFixture(t)
	ctx := context.Background()
	f.uc = event.NewEventUseCase(event.Dependencies{
		Repo: f.db.Queries, UoW: postgres.NewUnitOfWorker[event.IRepository](postgres.NewUoWFactory(f.db.Pool)),
		SignalPublishers: event.NewOutboxSignalPublisherFactory(time.Now),
		NoWork:           eventAnalytics.NewNoWorkReader(eventAnalyticsRepo.New(f.db.Queries), nil),
	})
	// the event records task opens (Blue's), and Red solves without one
	_, err := f.db.Pool.Exec(ctx, "INSERT INTO event_activity (event_id, user_id, team_id, kind, subject_id, at) VALUES ($1, $2, $3, 'task_opened', $4, now() - interval '1 minute')",
		f.eventID, f.captainID, f.blueID, f.staticChallenge)
	require.NoError(t, err)
	f.send(t, f.captainID, f.staticChallenge, "ICE{wrong}")
	var flag string
	require.NoError(t, f.db.Pool.QueryRow(ctx, "SELECT expected_flag FROM team_challenges WHERE event_team_id = $1 AND event_challenge_id = $2", f.blueID, f.staticChallenge).Scan(&flag))
	f.send(t, f.redCaptain, f.staticChallenge, flag)

	f.scan(t)
	items := f.cases(t, event.FairPlayCaseFilter{})
	require.Len(t, items, 1)
	require.Equal(t, "no_work", items[0].Rule)
	require.Equal(t, "check", items[0].Level, "worth a look, never a proof")
	detail, err := f.uc.GetFairPlayCase(ctx, f.eventID, items[0].ID)
	require.NoError(t, err)
	require.Len(t, detail.Facts, 1)
	require.Equal(t, "solved_without_work", detail.Facts[0].Kind)
	require.JSONEq(t, `{"no_access":true,"no_lab":false}`, string(detail.Facts[0].Payload))

	f.scan(t)
	require.Len(t, f.cases(t, event.FairPlayCaseFilter{}), 1, "a second pass does not open it again")
	_, err = f.uc.DecideFairPlayCase(ctx, f.eventID, items[0].ID, event.DecideFairPlayCaseInput{Outcome: fairPlayCaseModel.OutcomeNothing}, f.ownerID)
	require.NoError(t, err)
	f.scan(t)
	again := f.cases(t, event.FairPlayCaseFilter{})
	require.Len(t, again, 1)
	require.Equal(t, "decided", again[0].Status)
}

// A case that can annul only what its facts are about.
func TestFairPlayAnnulmentNamesATaskOfTheCase(t *testing.T) {
	f := newFairPlayFixture(t)
	ctx := context.Background()
	f.makeForeignFlag(t, "ICE{blue-own-flag-0004}")
	f.send(t, f.redCaptain, f.staticChallenge, "ICE{blue-own-flag-0004}")
	f.scan(t)
	items := f.cases(t, event.FairPlayCaseFilter{})
	require.Len(t, items, 1)
	_, err := f.uc.DecideFairPlayCase(ctx, f.eventID, items[0].ID, event.DecideFairPlayCaseInput{Outcome: fairPlayCaseModel.OutcomeAnswerAnnulled, Reason: "x", TeamID: f.blueID, ChallengeID: f.infraOne}, f.ownerID)
	require.ErrorIs(t, err, fairPlayCaseModel.ErrFairPlayTargetInvalid.Err(), "a task the facts are not about")
	require.Equal(t, "open", f.cases(t, event.FairPlayCaseFilter{})[0].Status)
}

// The jury can be wrong: a revision puts a new decision over the old one, the annulled answer comes back and the team gets a neutral
// message; the old decision stays in the history.
func TestFairPlayRevisionBringsTheAnswerBack(t *testing.T) {
	f := newFairPlayFixture(t)
	ctx := context.Background()
	f.makeForeignFlag(t, "ICE{blue-own-flag-0005}")
	f.send(t, f.captainID, f.staticChallenge, "ICE{blue-own-flag-0005}") // Blue solves its own task
	f.send(t, f.redCaptain, f.staticChallenge, "ICE{blue-own-flag-0005}")
	solves := func() int {
		return f.count(t, "SELECT count(*) FROM team_challenge_solves s JOIN team_challenges tc ON tc.id = s.team_challenge_id WHERE tc.event_team_id = $1 AND tc.event_challenge_id = $2", f.blueID, f.staticChallenge)
	}
	require.Equal(t, 1, solves())
	f.scan(t)
	items := f.cases(t, event.FairPlayCaseFilter{})
	require.Len(t, items, 1)

	_, err := f.uc.ReviseFairPlayCase(ctx, f.eventID, items[0].ID, event.DecideFairPlayCaseInput{Outcome: fairPlayCaseModel.OutcomeNothing, Reason: "x"}, f.ownerID)
	require.ErrorIs(t, err, fairPlayCaseModel.ErrFairPlayCaseDecided.Err(), "an open case is decided, not revised")
	_, err = f.uc.DecideFairPlayCase(ctx, f.eventID, items[0].ID, event.DecideFairPlayCaseInput{Outcome: fairPlayCaseModel.OutcomeAnswerAnnulled, Reason: "handed over", TeamID: f.blueID, ChallengeID: f.staticChallenge}, f.ownerID)
	require.NoError(t, err)
	require.Equal(t, 0, solves())

	_, err = f.uc.ReviseFairPlayCase(ctx, f.eventID, items[0].ID, event.DecideFairPlayCaseInput{Outcome: fairPlayCaseModel.OutcomeNothing}, f.ownerID)
	require.ErrorIs(t, err, fairPlayCaseModel.ErrFairPlayReasonInvalid.Err(), "a revision needs a reason")
	revised, err := f.uc.ReviseFairPlayCase(ctx, f.eventID, items[0].ID, event.DecideFairPlayCaseInput{Outcome: fairPlayCaseModel.OutcomeNothing, Reason: "the flag was Blue's own"}, f.ownerID)
	require.NoError(t, err)
	require.Equal(t, 1, solves(), "the annulled answer is back")
	require.Equal(t, "decided", revised.Status)
	require.NotNil(t, revised.Outcome)
	require.Equal(t, 0, *revised.Outcome)
	require.NotEmpty(t, revised.TeamMessage, "the team is told, neutrally, that the decision changed")
	require.Len(t, revised.Decisions, 2)
	require.Equal(t, "decision", revised.Decisions[0].Kind)
	require.Equal(t, 2, revised.Decisions[0].Outcome)
	require.Equal(t, "revision", revised.Decisions[1].Kind)
	require.Len(t, f.journal(t, event.JournalFilter{Actions: []string{"cases.revised"}}), 1)
}

// An open case whose facts are gone is closed by the pass itself, without a decision, and left out of the list.
func TestFairPlayWithdrawsACaseWhoseFactsAreGone(t *testing.T) {
	f := newFairPlayFixture(t)
	ctx := context.Background()
	f.makeForeignFlag(t, "ICE{blue-own-flag-0006}")
	f.send(t, f.redCaptain, f.staticChallenge, "ICE{blue-own-flag-0006}")
	f.scan(t)
	require.Len(t, f.cases(t, event.FairPlayCaseFilter{}), 1)

	// Red is hidden: its submissions no longer count
	_, err := f.uc.SetTeamHidden(ctx, f.eventID, f.redID, true, "left the room")
	require.NoError(t, err)
	f.scan(t)
	require.Empty(t, f.cases(t, event.FairPlayCaseFilter{}), "withdrawn cases are left out by default")
	gone := f.cases(t, event.FairPlayCaseFilter{Status: "withdrawn"})
	require.Len(t, gone, 1)
	require.Nil(t, gone[0].Outcome, "no decision")
	require.Empty(t, f.journal(t, event.JournalFilter{Actions: []string{"cases"}}), "and nothing in the journal")

	// the facts come back: the case is open again, not a second one
	_, err = f.uc.SetTeamHidden(ctx, f.eventID, f.redID, false, "back")
	require.NoError(t, err)
	f.scan(t)
	again := f.cases(t, event.FairPlayCaseFilter{})
	require.Len(t, again, 1)
	require.Equal(t, gone[0].ID, again[0].ID)
	require.Equal(t, "open", again[0].Status)
}

func (f *fairPlayFixture) submit(who uuid.UUID, answer string) error {
	_, err := f.uc.SubmitChallenge(context.Background(), f.eventID, who, f.staticChallenge, event.SubmitChallengeInput{Answer: answer, IdempotencyKey: uuid.Must(uuid.NewV7()), ReceivedAt: time.Now()})
	return err
}

func (f *fairPlayFixture) openCase(t *testing.T, value string) event.FairPlayCaseView {
	t.Helper()
	f.makeForeignFlag(t, value)
	f.send(t, f.redCaptain, f.staticChallenge, value)
	f.scan(t)
	items := f.cases(t, event.FairPlayCaseFilter{})
	require.Len(t, items, 1)
	return items[0]
}

// A suspended team cannot answer or open hints; an excluded team is out of the rating too and hidden; a revision gives it all back.
func TestFairPlayTeamStandings(t *testing.T) {
	f := newFairPlayFixture(t)
	ctx := context.Background()
	c := f.openCase(t, "ICE{blue-own-flag-0007}")
	hidden := func() bool {
		var h bool
		require.NoError(t, f.db.Pool.QueryRow(ctx, "SELECT hidden FROM event_teams WHERE id = $1", f.blueID).Scan(&h))
		return h
	}

	_, err := f.uc.DecideFairPlayCase(ctx, f.eventID, c.ID, event.DecideFairPlayCaseInput{Outcome: fairPlayCaseModel.OutcomeTeamSuspended, Reason: "x", TeamID: f.smallID}, f.ownerID)
	require.ErrorIs(t, err, fairPlayCaseModel.ErrFairPlayTargetInvalid.Err(), "a team outside the case")
	_, err = f.uc.DecideFairPlayCase(ctx, f.eventID, c.ID, event.DecideFairPlayCaseInput{Outcome: fairPlayCaseModel.OutcomeTeamSuspended, Reason: "the flag of another team", TeamID: f.redID}, f.ownerID)
	require.NoError(t, err)
	require.ErrorIs(t, f.submit(f.redCaptain, "ICE{wrong}"), eventTeamModel.ErrEventTeamStanding.Err(), "a suspended team does not answer")
	own, err := f.uc.GetOwnTeam(ctx, f.eventID, f.redCaptain)
	require.NoError(t, err)
	require.NotEmpty(t, own.Notice, "the team sees one neutral line")
	board, err := f.uc.ListOwnChallenges(ctx, f.eventID, f.redCaptain)
	require.NoError(t, err)
	require.NotEmpty(t, board, "it still reads the tasks")
	blue, err := f.uc.GetOwnTeam(ctx, f.eventID, f.captainID)
	require.NoError(t, err)
	require.Empty(t, blue.Notice, "another team sees nothing")

	_, err = f.uc.ReviseFairPlayCase(ctx, f.eventID, c.ID, event.DecideFairPlayCaseInput{Outcome: fairPlayCaseModel.OutcomeTeamExcluded, Reason: "worse than first thought", TeamID: f.redID}, f.ownerID)
	require.NoError(t, err)
	require.ErrorIs(t, f.submit(f.redCaptain, "ICE{wrong}"), eventTeamModel.ErrEventTeamStanding.Err())
	var redHidden bool
	require.NoError(t, f.db.Pool.QueryRow(ctx, "SELECT hidden FROM event_teams WHERE id = $1", f.redID).Scan(&redHidden))
	require.True(t, redHidden, "an excluded team is out of the results")
	_, err = f.uc.SetTeamHidden(f.asOwner(), f.eventID, f.redID, false, "")
	require.ErrorIs(t, err, eventTeamModel.ErrEventTeamExcluded.Err(), "only a revision brings it back")
	require.False(t, hidden())

	_, err = f.uc.ReviseFairPlayCase(ctx, f.eventID, c.ID, event.DecideFairPlayCaseInput{Outcome: fairPlayCaseModel.OutcomeNothing, Reason: "it was a mistake"}, f.ownerID)
	require.NoError(t, err)
	require.NoError(t, f.db.Pool.QueryRow(ctx, "SELECT hidden FROM event_teams WHERE id = $1", f.redID).Scan(&redHidden))
	require.False(t, redHidden, "the flag is as it was")
	require.NoError(t, f.submit(f.redCaptain, "ICE{wrong}"))
	own, err = f.uc.GetOwnTeam(ctx, f.eventID, f.redCaptain)
	require.NoError(t, err)
	require.Empty(t, own.Notice)
	var actions []string
	rows, qErr := f.db.Pool.Query(ctx, "SELECT action FROM event_journal WHERE event_id = $1 ORDER BY at, id", f.eventID)
	require.NoError(t, qErr)
	for rows.Next() {
		var a string
		require.NoError(t, rows.Scan(&a))
		actions = append(actions, a)
	}
	rows.Close()
	require.Contains(t, actions, "team.suspended")
	require.Contains(t, actions, "team.excluded")
	require.Contains(t, actions, "team.restored", "%v", actions)
}

// Excluding a person takes them out of the team and the event; a captain hands the captaincy on; a revision brings them back.
func TestFairPlayPersonExcluded(t *testing.T) {
	f := newFairPlayFixture(t)
	ctx := context.Background()
	var second uuid.UUID
	require.NoError(t, f.db.Pool.QueryRow(ctx, "INSERT INTO users SELECT (jsonb_populate_record(NULL::users, to_jsonb(u) || jsonb_build_object('id', gen_random_uuid(), 'email', 'second@fair.test'))).* FROM users u WHERE u.id = $1 RETURNING id", f.redCaptain).Scan(&second))
	_, err := f.db.Pool.Exec(ctx, "INSERT INTO event_participants (event_id, user_id, status, created_at, team_id, team_role) VALUES ($1, $2, $3, now(), $4, 1)", f.eventID, second, int16(participantModel.StatusApproved), f.redID)
	require.NoError(t, err)
	_, err = f.db.Pool.Exec(ctx, "UPDATE event_teams SET member_count = 2 WHERE id = $1", f.redID)
	require.NoError(t, err)
	c := f.openCase(t, "ICE{blue-own-flag-0008}")

	_, err = f.uc.DecideFairPlayCase(ctx, f.eventID, c.ID, event.DecideFairPlayCaseInput{Outcome: fairPlayCaseModel.OutcomePersonExcluded, Reason: "x", TeamID: f.redID}, f.ownerID)
	require.ErrorIs(t, err, fairPlayCaseModel.ErrFairPlayTargetInvalid.Err(), "a person is named")
	_, err = f.uc.DecideFairPlayCase(ctx, f.eventID, c.ID, event.DecideFairPlayCaseInput{Outcome: fairPlayCaseModel.OutcomePersonExcluded, Reason: "sent the flag", TeamID: f.redID, UserID: f.redCaptain}, f.ownerID)
	require.NoError(t, err)
	var status int16
	var teamID *uuid.UUID
	require.NoError(t, f.db.Pool.QueryRow(ctx, "SELECT status, team_id FROM event_participants WHERE event_id = $1 AND user_id = $2", f.eventID, f.redCaptain).Scan(&status, &teamID))
	require.Equal(t, int16(participantModel.StatusRejected), status, "the access to the event is closed")
	require.Nil(t, teamID)
	var captain uuid.UUID
	var members int
	require.NoError(t, f.db.Pool.QueryRow(ctx, "SELECT captain_id, member_count FROM event_teams WHERE id = $1", f.redID).Scan(&captain, &members))
	require.Equal(t, second, captain, "the captaincy goes on, the team stays")
	require.Equal(t, 1, members)

	_, err = f.uc.ReviseFairPlayCase(ctx, f.eventID, c.ID, event.DecideFairPlayCaseInput{Outcome: fairPlayCaseModel.OutcomeNothing, Reason: "not them"}, f.ownerID)
	require.NoError(t, err)
	require.NoError(t, f.db.Pool.QueryRow(ctx, "SELECT status, team_id FROM event_participants WHERE event_id = $1 AND user_id = $2", f.eventID, f.redCaptain).Scan(&status, &teamID))
	require.Equal(t, int16(participantModel.StatusApproved), status)
	require.NotNil(t, teamID)
	require.Equal(t, f.redID, *teamID)
	require.NoError(t, f.db.Pool.QueryRow(ctx, "SELECT captain_id, member_count FROM event_teams WHERE id = $1", f.redID).Scan(&captain, &members))
	require.Equal(t, second, captain, "the captaincy stays with whoever took it")
	require.Equal(t, 2, members)
}

// The team hears once per decision, in the transaction of the decision; "nothing" says nothing; a revision tells that it changed.
func TestFairPlayDecisionTellsTheTeamOnce(t *testing.T) {
	f := newFairPlayFixture(t)
	ctx := context.Background()
	told := func() int {
		return f.count(t, "SELECT count(*) FROM signal_outbox WHERE signal_type = 'participant.fair_play.decision'")
	}
	c := f.openCase(t, "ICE{blue-own-flag-0009}")
	_, err := f.uc.DecideFairPlayCase(ctx, f.eventID, c.ID, event.DecideFairPlayCaseInput{Outcome: fairPlayCaseModel.OutcomeWarning}, f.ownerID)
	require.Error(t, err, "a warning needs a reason")
	require.Equal(t, 0, told(), "a refused decision tells nobody")
	_, err = f.uc.DecideFairPlayCase(ctx, f.eventID, c.ID, event.DecideFairPlayCaseInput{Outcome: fairPlayCaseModel.OutcomeWarning, Reason: "keep to the rules"}, f.ownerID)
	require.NoError(t, err)
	require.Equal(t, 1, told(), "the one person of the team who sent it")
	var payload string
	require.NoError(t, f.db.Pool.QueryRow(ctx, "SELECT payload::text FROM signal_outbox WHERE signal_type = 'participant.fair_play.decision'").Scan(&payload))
	require.NotContains(t, payload, "flag", "the message names no rule")
	require.Equal(t, 1, f.count(t, "SELECT count(*) FROM fair_play_cases WHERE id = $1 AND team_notified_at IS NOT NULL", c.ID))

	_, err = f.uc.ReviseFairPlayCase(ctx, f.eventID, c.ID, event.DecideFairPlayCaseInput{Outcome: fairPlayCaseModel.OutcomeNothing, Reason: "a mistake"}, f.ownerID)
	require.NoError(t, err)
	require.Equal(t, 2, told(), "the revision is told once more")

	// a case decided as "nothing" from the start says nothing
	f2 := newFairPlayFixture(t)
	c2 := f2.openCase(t, "ICE{blue-own-flag-0010}")
	_, err = f2.uc.DecideFairPlayCase(ctx, f2.eventID, c2.ID, event.DecideFairPlayCaseInput{Outcome: fairPlayCaseModel.OutcomeNothing}, f2.ownerID)
	require.NoError(t, err)
	require.Equal(t, 0, f2.count(t, "SELECT count(*) FROM signal_outbox WHERE signal_type = 'participant.fair_play.decision'"))
}

// "Повідомити про проблему": a problem goes to the organisers with the state of the machines attached, a team has at most five waiting,
// the answer is one and is told to the team once.
func TestFairPlayReportsProblemAndAnswer(t *testing.T) {
	f := newFairPlayFixture(t)
	ctx := context.Background()
	sent, err := f.uc.SendFairPlayReport(ctx, f.eventID, f.redCaptain, event.SendFairPlayReportInput{Kind: "problem", ChallengeID: f.staticChallenge, Body: "  the page does not open  "})
	require.NoError(t, err)
	require.Equal(t, "the page does not open", sent.Body)
	_, err = f.uc.SendFairPlayReport(ctx, f.eventID, f.redCaptain, event.SendFairPlayReportInput{Kind: "problem", Body: " "})
	require.ErrorIs(t, err, fairPlayCaseModel.ErrFairPlayReportInvalid.Err())
	_, err = f.uc.SendFairPlayReport(ctx, f.eventID, f.redCaptain, event.SendFairPlayReportInput{Kind: "problem", ChallengeID: uuid.Must(uuid.NewV7()), Body: "x"})
	require.ErrorIs(t, err, fairPlayCaseModel.ErrFairPlayReportInvalid.Err(), "a task of no event")
	_, err = f.uc.SendFairPlayReport(ctx, f.eventID, f.redCaptain, event.SendFairPlayReportInput{Kind: "appeal", Body: "unfair"})
	require.ErrorIs(t, err, fairPlayCaseModel.ErrFairPlayNoDecision.Err(), "nothing to appeal against yet")
	for i := 1; i < fairPlayCaseModel.MaxOpenReports; i++ {
		_, err = f.uc.SendFairPlayReport(ctx, f.eventID, f.redCaptain, event.SendFairPlayReportInput{Kind: "problem", Body: "another"})
		require.NoError(t, err)
	}
	_, err = f.uc.SendFairPlayReport(ctx, f.eventID, f.redCaptain, event.SendFairPlayReportInput{Kind: "problem", Body: "one too many"})
	require.ErrorIs(t, err, fairPlayCaseModel.ErrFairPlayReportLimit.Err())
	_, err = f.uc.SendFairPlayReport(ctx, f.eventID, f.captainID, event.SendFairPlayReportInput{Kind: "problem", Body: "the other team has its own five"})
	require.NoError(t, err)

	reports, err := f.uc.ListFairPlayReports(ctx, f.eventID, event.FairPlayReportFilter{Kind: "problem", Status: "open", TeamID: f.redID}, 0)
	require.NoError(t, err)
	require.Len(t, reports, 5)
	one, err := f.uc.GetFairPlayReport(ctx, f.eventID, sent.ID)
	require.NoError(t, err)
	require.Contains(t, string(one.Context), "machines", "the state of the machines is attached")
	require.NotContains(t, string(one.Context), "ip", "no address")

	_, err = f.uc.AnswerFairPlayReport(ctx, f.eventID, sent.ID, "it is fixed", f.ownerID, false, true)
	require.Error(t, err, "a problem is answered by an organiser, not by the jury alone")
	answered, err := f.uc.AnswerFairPlayReport(ctx, f.eventID, sent.ID, "it is fixed", f.ownerID, true, false)
	require.NoError(t, err)
	require.Equal(t, "answered", answered.Status)
	_, err = f.uc.AnswerFairPlayReport(ctx, f.eventID, sent.ID, "once more", f.ownerID, true, true)
	require.ErrorIs(t, err, fairPlayCaseModel.ErrFairPlayReportAnswered.Err(), "one answer, no conversation")
	require.Equal(t, 1, f.count(t, "SELECT count(*) FROM signal_outbox WHERE signal_type = 'participant.fair_play.answer'"))
	entries := f.journal(t, event.JournalFilter{Actions: []string{"reports.answered"}})
	require.Len(t, entries, 1)
	require.Empty(t, entries[0].Reason, "the journal says the report was answered; the text lives in the report only")
	own, err := f.uc.ListOwnFairPlayReports(ctx, f.eventID, f.redCaptain)
	require.NoError(t, err)
	require.Len(t, own, 5)
	require.Equal(t, "it is fixed", func() string {
		for _, r := range own {
			if r.ID == sent.ID {
				return r.Answer
			}
		}
		return ""
	}())
	otherTeam, err := f.uc.ListOwnFairPlayReports(ctx, f.eventID, f.captainID)
	require.NoError(t, err)
	require.Len(t, otherTeam, 1, "a team reads only its own")

	// a report opens no case by itself; a person opens one, once
	require.Empty(t, f.cases(t, event.FairPlayCaseFilter{}))
	opened, err := f.uc.OpenFairPlayCaseFromReport(ctx, f.eventID, sent.ID, f.ownerID)
	require.NoError(t, err)
	require.Equal(t, "report", opened.Rule)
	require.Len(t, opened.Teams, 1)
	require.Equal(t, f.redID, opened.Teams[0].ID)
	again, err := f.uc.OpenFairPlayCaseFromReport(ctx, f.eventID, sent.ID, f.ownerID)
	require.NoError(t, err)
	require.Equal(t, opened.ID, again.ID, "the same case")
	require.Len(t, f.cases(t, event.FairPlayCaseFilter{}), 1)
	f.scan(t)
	require.Equal(t, "open", f.cases(t, event.FairPlayCaseFilter{})[0].Status, "the pass leaves a case of a person alone")
}

// An appeal goes to the jury, against the latest decision about the team, and is answered by another person than the one who decided.
func TestFairPlayAppealIsAnsweredByAnother(t *testing.T) {
	f := newFairPlayFixture(t)
	ctx := context.Background()
	c := f.openCase(t, "ICE{blue-own-flag-0011}")
	_, err := f.uc.DecideFairPlayCase(ctx, f.eventID, c.ID, event.DecideFairPlayCaseInput{Outcome: fairPlayCaseModel.OutcomeWarning, Reason: "keep to the rules"}, f.ownerID)
	require.NoError(t, err)
	appeal, err := f.uc.SendFairPlayReport(ctx, f.eventID, f.redCaptain, event.SendFairPlayReportInput{Kind: "appeal", Body: "it was our own flag"})
	require.NoError(t, err)

	_, err = f.uc.AnswerFairPlayReport(ctx, f.eventID, appeal.ID, "looked again", f.ownerID, true, false)
	require.Error(t, err, "an appeal is the jury's")
	var other uuid.UUID
	require.NoError(t, f.db.Pool.QueryRow(ctx, "INSERT INTO users SELECT (jsonb_populate_record(NULL::users, to_jsonb(u) || jsonb_build_object('id', gen_random_uuid(), 'email', 'jury@fair.test'))).* FROM users u WHERE u.id = $1 RETURNING id", f.ownerID).Scan(&other))
	// nobody else holds the jury key yet: the one who decided may answer
	_, err = f.uc.AnswerFairPlayReport(ctx, f.eventID, appeal.ID, "looked again", f.ownerID, false, true)
	require.NoError(t, err)
	_, err = f.uc.SendFairPlayReport(ctx, f.eventID, f.redCaptain, event.SendFairPlayReportInput{Kind: "appeal", Body: "once more"})
	require.ErrorIs(t, err, fairPlayCaseModel.ErrFairPlayReportLimit.Err(), "one appeal against one decision")
	_, err = f.uc.ReviseFairPlayCase(ctx, f.eventID, c.ID, event.DecideFairPlayCaseInput{Outcome: fairPlayCaseModel.OutcomeWarning, Reason: "keep to the rules, again"}, f.ownerID)
	require.NoError(t, err)
	appeal, err = f.uc.SendFairPlayReport(ctx, f.eventID, f.redCaptain, event.SendFairPlayReportInput{Kind: "appeal", Body: "against the revision"})
	require.NoError(t, err, "a revision is a new decision")
	// the second juror holds the key through a group
	var group uuid.UUID
	require.NoError(t, f.db.Pool.QueryRow(ctx, "INSERT INTO access_groups (name) VALUES ('Jury') RETURNING id").Scan(&group))
	_, err = f.db.Pool.Exec(ctx, "INSERT INTO access_group_members (group_id, user_id) VALUES ($1, $2)", group, other)
	require.NoError(t, err)
	_, err = f.db.Pool.Exec(ctx, "INSERT INTO event_access_grants (event_id, subject_type, subject_id, role_key) VALUES ($1, 'group', $2, 'event_jury')", f.eventID, group)
	require.NoError(t, err)
	_, err = f.uc.AnswerFairPlayReport(ctx, f.eventID, appeal.ID, "looked again", f.ownerID, false, true)
	require.ErrorIs(t, err, fairPlayCaseModel.ErrFairPlayAnswerBySameDecider.Err(), "another person can answer, so the one who decided does not")
	answered, err := f.uc.AnswerFairPlayReport(ctx, f.eventID, appeal.ID, "the decision stands", other, false, true)
	require.NoError(t, err)
	require.Equal(t, "answered", answered.Status)
}

// Two cases stand on the suspension of one team: revising one does not lift it, revising the last one does.
func TestFairPlayStandingStaysWhileAnotherDecisionStands(t *testing.T) {
	f := newFairPlayFixture(t)
	ctx := context.Background()
	var caseIDs []uuid.UUID
	for _, body := range []string{"the first", "the second"} {
		report, err := f.uc.SendFairPlayReport(ctx, f.eventID, f.redCaptain, event.SendFairPlayReportInput{Kind: "problem", Body: body})
		require.NoError(t, err)
		opened, err := f.uc.OpenFairPlayCaseFromReport(ctx, f.eventID, report.ID, f.ownerID)
		require.NoError(t, err)
		_, err = f.uc.DecideFairPlayCase(ctx, f.eventID, opened.ID, event.DecideFairPlayCaseInput{Outcome: fairPlayCaseModel.OutcomeTeamSuspended, Reason: "x", TeamID: f.redID}, f.ownerID)
		require.NoError(t, err)
		caseIDs = append(caseIDs, opened.ID)
	}
	suspended := func() bool {
		var at *time.Time
		require.NoError(t, f.db.Pool.QueryRow(ctx, "SELECT suspended_at FROM event_teams WHERE id = $1", f.redID).Scan(&at))
		return at != nil
	}
	require.True(t, suspended())
	_, err := f.uc.ReviseFairPlayCase(ctx, f.eventID, caseIDs[0], event.DecideFairPlayCaseInput{Outcome: fairPlayCaseModel.OutcomeNothing, Reason: "not this one"}, f.ownerID)
	require.NoError(t, err)
	require.True(t, suspended(), "the second decision still stands")
	_, err = f.uc.ReviseFairPlayCase(ctx, f.eventID, caseIDs[1], event.DecideFairPlayCaseInput{Outcome: fairPlayCaseModel.OutcomeNothing, Reason: "nor this one"}, f.ownerID)
	require.NoError(t, err)
	require.False(t, suspended(), "no decision stands any more")
}

// A report names only a task the team sees now; a task that does not exist and a task hidden from the team give the same answer.
func TestFairPlayReportTaskMustBeVisible(t *testing.T) {
	f := newFairPlayFixture(t)
	ctx := context.Background()
	_, err := f.uc.SendFairPlayReport(ctx, f.eventID, f.redCaptain, event.SendFairPlayReportInput{Kind: "problem", Body: "the machine", ChallengeID: uuid.Must(uuid.NewV7())})
	require.ErrorIs(t, err, fairPlayCaseModel.ErrFairPlayReportInvalid.Err())
	_, err = f.uc.SendFairPlayReport(ctx, f.eventID, f.redCaptain, event.SendFairPlayReportInput{Kind: "problem", Body: "the machine", ChallengeID: f.staticChallenge})
	require.NoError(t, err, "a task of the board")
	_, err = f.db.Pool.Exec(ctx, "UPDATE event_challenges SET published = false WHERE id = $1", f.staticChallenge)
	require.NoError(t, err)
	_, err = f.uc.SendFairPlayReport(ctx, f.eventID, f.redCaptain, event.SendFairPlayReportInput{Kind: "problem", Body: "the machine", ChallengeID: f.staticChallenge})
	require.ErrorIs(t, err, fairPlayCaseModel.ErrFairPlayReportInvalid.Err(), "a task the team does not see")
}

// In an individual event the team is the person: excluding the person is not offered (exclude the team).
func TestFairPlayPersonExclusionIsNotOfferedInAnIndividualEvent(t *testing.T) {
	f := newFairPlayFixture(t)
	ctx := context.Background()
	c := f.openCase(t, "ICE{blue-own-flag-0012}")
	_, err := f.db.Pool.Exec(ctx, "UPDATE event_teams SET individual = true WHERE id = $1", f.redID)
	require.NoError(t, err)
	_, err = f.uc.DecideFairPlayCase(ctx, f.eventID, c.ID, event.DecideFairPlayCaseInput{Outcome: fairPlayCaseModel.OutcomePersonExcluded, Reason: "x", TeamID: f.redID, UserID: f.redCaptain}, f.ownerID)
	require.ErrorIs(t, err, fairPlayCaseModel.ErrFairPlayOutcomeUnavailable.Err())
	_, err = f.uc.DecideFairPlayCase(ctx, f.eventID, c.ID, event.DecideFairPlayCaseInput{Outcome: fairPlayCaseModel.OutcomeTeamExcluded, Reason: "x", TeamID: f.redID}, f.ownerID)
	require.NoError(t, err, "the team goes instead")
}

// A decision of the jury and an answer happen one after the other: an answer that waits for a decision in flight is refused once it commits.
func TestFairPlayAnswerWaitsForTheDecisionInFlight(t *testing.T) {
	f := newFairPlayFixture(t)
	ctx := context.Background()
	tx, err := f.db.Pool.Begin(ctx)
	require.NoError(t, err)
	defer func() { _ = tx.Rollback(ctx) }()
	_, err = tx.Exec(ctx, "UPDATE event_teams SET suspended_at = now() WHERE id = $1", f.redID)
	require.NoError(t, err)
	done := make(chan error, 1)
	go func() { done <- f.submit(f.redCaptain, "ICE{wrong}") }()
	select {
	case got := <-done:
		t.Fatalf("the answer did not wait for the decision: %v", got)
	case <-time.After(500 * time.Millisecond):
	}
	require.NoError(t, tx.Commit(ctx))
	select {
	case got := <-done:
		require.ErrorIs(t, got, eventTeamModel.ErrEventTeamStanding.Err(), "an answer after the decision does not count")
	case <-time.After(10 * time.Second):
		t.Fatal("the answer never finished")
	}
}

// The migration of step 2 goes down and up again with its data in place (reports, a case of a report, a decision with its notice).
func TestFairPlayStatesMigrationGoesDownAndUpWithData(t *testing.T) {
	f := newFairPlayFixture(t)
	ctx := context.Background()
	report, err := f.uc.SendFairPlayReport(ctx, f.eventID, f.redCaptain, event.SendFairPlayReportInput{Kind: "problem", Body: "x"})
	require.NoError(t, err)
	opened, err := f.uc.OpenFairPlayCaseFromReport(ctx, f.eventID, report.ID, f.ownerID)
	require.NoError(t, err)
	_, err = f.uc.DecideFairPlayCase(ctx, f.eventID, opened.ID, event.DecideFairPlayCaseInput{Outcome: fairPlayCaseModel.OutcomeTeamSuspended, Reason: "x", TeamID: f.redID}, f.ownerID)
	require.NoError(t, err)

	sqlDB := stdlib.OpenDBFromPool(f.db.Pool)
	defer func() { _ = sqlDB.Close() }()
	driver, err := migratepgx.WithInstance(sqlDB, &migratepgx.Config{})
	require.NoError(t, err)
	m, err := migrate.NewWithDatabaseInstance("file://../../delivery/repository/postgres/migrations", "postgres", driver)
	require.NoError(t, err)
	defer func() { _, _ = m.Close() }()
	before, _, err := m.Version()
	require.NoError(t, err)
	require.NoError(t, m.Steps(-1), "down with data")
	require.NoError(t, m.Up(), "and up again")
	after, dirty, err := m.Version()
	require.NoError(t, err)
	require.False(t, dirty)
	require.Equal(t, before, after)
}

// The button on the page of the team and the sending of an appeal read one rule.
func TestFairPlayCanAppealAgreesWithSendingAnAppeal(t *testing.T) {
	f := newFairPlayFixture(t)
	ctx := context.Background()
	canAppeal := func() bool {
		own, err := f.uc.GetOwnTeam(ctx, f.eventID, f.redCaptain)
		require.NoError(t, err)
		return own.CanAppeal
	}
	send := func() error {
		_, err := f.uc.SendFairPlayReport(ctx, f.eventID, f.redCaptain, event.SendFairPlayReportInput{Kind: "appeal", Body: "it was our own flag"})
		return err
	}
	require.False(t, canAppeal(), "no decision yet")
	require.ErrorIs(t, send(), fairPlayCaseModel.ErrFairPlayNoDecision.Err())

	c := f.openCase(t, "ICE{blue-own-flag-0013}")
	_, err := f.uc.DecideFairPlayCase(ctx, f.eventID, c.ID, event.DecideFairPlayCaseInput{Outcome: fairPlayCaseModel.OutcomeNothing}, f.ownerID)
	require.NoError(t, err)
	require.False(t, canAppeal(), "\"nothing\" says nothing to the team: nothing to appeal")
	require.ErrorIs(t, send(), fairPlayCaseModel.ErrFairPlayNoDecision.Err())

	_, err = f.uc.ReviseFairPlayCase(ctx, f.eventID, c.ID, event.DecideFairPlayCaseInput{Outcome: fairPlayCaseModel.OutcomeWarning, Reason: "after all"}, f.ownerID)
	require.NoError(t, err)
	require.True(t, canAppeal())
	require.NoError(t, send())
	require.False(t, canAppeal(), "an appeal is sent against this decision")
	require.ErrorIs(t, send(), fairPlayCaseModel.ErrFairPlayReportLimit.Err())

	_, err = f.uc.ReviseFairPlayCase(ctx, f.eventID, c.ID, event.DecideFairPlayCaseInput{Outcome: fairPlayCaseModel.OutcomeWarning, Reason: "once more"}, f.ownerID)
	require.NoError(t, err)
	require.True(t, canAppeal(), "a revision is a new decision")
	blue, err := f.uc.GetOwnTeam(ctx, f.eventID, f.captainID)
	require.NoError(t, err)
	require.False(t, blue.CanAppeal, "another team has nothing to appeal")
}

// The answer has the limit of the report itself, longer than a reason of the journal: it must still be saved.
func TestFairPlayReportTakesAnAnswerOfTheFullLength(t *testing.T) {
	f := newFairPlayFixture(t)
	ctx := context.Background()
	sent, err := f.uc.SendFairPlayReport(ctx, f.eventID, f.redCaptain, event.SendFairPlayReportInput{Kind: "problem", Body: "the page does not open"})
	require.NoError(t, err)
	answer := strings.Repeat("я", fairPlayCaseModel.MaxReportLength)

	answered, err := f.uc.AnswerFairPlayReport(ctx, f.eventID, sent.ID, answer, f.ownerID, true, false)

	require.NoError(t, err)
	require.Equal(t, answer, answered.Answer)
	require.Len(t, f.journal(t, event.JournalFilter{Actions: []string{"reports.answered"}}), 1)
}

// A case a person writes down: the team and the task are of this event, it is journalled, and the table finds it by the task.
func TestFairPlayCaseOpenedByHand(t *testing.T) {
	f := newFairPlayFixture(t)
	ctx := context.Background()
	in := event.OpenFairPlayCaseInput{TeamID: f.blueID, ChallengeID: f.staticChallenge, Note: "  answers read aloud  "}

	other := newFairPlayFixture(t)
	_, err := f.uc.OpenFairPlayCase(ctx, f.eventID, event.OpenFairPlayCaseInput{TeamID: other.blueID, Note: "x"}, f.ownerID)
	require.ErrorIs(t, err, fairPlayCaseModel.ErrFairPlayTargetInvalid.Err(), "a team of another event")
	_, err = f.uc.OpenFairPlayCase(ctx, f.eventID, event.OpenFairPlayCaseInput{TeamID: f.blueID, ChallengeID: other.staticChallenge, Note: "x"}, f.ownerID)
	require.ErrorIs(t, err, fairPlayCaseModel.ErrFairPlayTargetInvalid.Err(), "a task of another event")
	_, err = f.uc.OpenFairPlayCase(ctx, f.eventID, event.OpenFairPlayCaseInput{TeamID: f.blueID, Note: "   "}, f.ownerID)
	require.ErrorIs(t, err, fairPlayCaseModel.ErrFairPlayReasonInvalid.Err(), "what happened is required")

	teams, err := f.uc.FairPlayTeams(ctx, f.eventID)
	require.NoError(t, err)
	require.Contains(t, teams, event.FairPlayTaskView{ID: f.blueID, Name: "Blue"})

	opened, err := f.uc.OpenFairPlayCase(ctx, f.eventID, in, f.ownerID)
	require.NoError(t, err)
	require.Equal(t, "manual", opened.Rule)
	require.Equal(t, "open", opened.Status)
	require.Len(t, opened.Facts, 1)
	require.JSONEq(t, `{"author_id":"`+f.ownerID.String()+`","note":"answers read aloud"}`, string(opened.Facts[0].Payload))
	require.Len(t, f.journal(t, event.JournalFilter{Actions: []string{"cases.opened"}}), 1)

	f.scan(t)
	require.Len(t, f.cases(t, event.FairPlayCaseFilter{}), 1, "the engine's pass does not withdraw it")

	var task string
	require.NoError(t, f.db.Pool.QueryRow(ctx, "SELECT snapshot ->> 'name' FROM event_challenges WHERE id = $1", f.staticChallenge).Scan(&task))
	require.NotEmpty(t, task)
	page := func(search string) []event.FairPlayCaseView {
		items, total, pageErr := f.uc.ListFairPlayCasesPage(ctx, f.eventID, event.FairPlayTableQuery{Search: search})
		require.NoError(t, pageErr)
		require.Equal(t, int64(len(items)), total)
		return items
	}
	byTask := page(task)
	require.Len(t, byTask, 1, "found by the task")
	require.Equal(t, task, byTask[0].ChallengeName)
	require.Equal(t, f.staticChallenge, *byTask[0].ChallengeID)
	require.Len(t, page("Blue"), 1, "found by the team")
	require.Empty(t, page("no such thing"))
}

// The page of a case of another team's flag says when the owner solved the task and who sent the flag.
func TestFairPlayCaseTellsWhatStandsAroundIt(t *testing.T) {
	f := newFairPlayFixture(t)
	ctx := context.Background()
	f.makeForeignFlag(t, "ICE{blue-own-flag-0011}")
	f.send(t, f.captainID, f.staticChallenge, "ICE{blue-own-flag-0011}")
	f.send(t, f.redCaptain, f.staticChallenge, "ICE{blue-own-flag-0011}")
	_, err := f.db.Pool.Exec(ctx, "INSERT INTO event_activity (event_id, user_id, team_id, kind, subject_id, at) VALUES ($1, $2, $3, 'task_opened', $4, now())",
		f.eventID, f.redCaptain, f.redID, f.staticChallenge)
	require.NoError(t, err)
	_, err = f.db.Pool.Exec(ctx, "UPDATE users SET first_name = 'Olena', last_name = 'Koval' WHERE id = $1", f.redCaptain)
	require.NoError(t, err)
	f.scan(t)
	items := f.cases(t, event.FairPlayCaseFilter{})
	require.Len(t, items, 1)
	detail, err := f.uc.GetFairPlayCase(ctx, f.eventID, items[0].ID)
	require.NoError(t, err)
	require.Equal(t, "Olena Koval", detail.Facts[0].Person)
	seen := map[string]uuid.UUID{}
	for _, e := range detail.Events {
		seen[e.Kind+" "+e.TeamID.String()] = e.ChallengeID
	}
	require.Contains(t, seen, "solved "+f.blueID.String())
	require.Contains(t, seen, "first_open "+f.redID.String())
}
