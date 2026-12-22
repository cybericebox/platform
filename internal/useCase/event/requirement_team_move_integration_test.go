package event_test

import (
	"context"
	"sync"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/backend/internal/delivery/repository/eventFormRepo"
	eventFormModel "github.com/cybericebox/backend/internal/model/eventForm"
	participantModel "github.com/cybericebox/backend/internal/model/participant"
	"github.com/cybericebox/backend/internal/useCase/event"
)

// teamMoveFixture is a team requirement (the captain of Blue is the audience) and a person outside the team who can join it.
type teamMoveFixture struct {
	*flagAttemptFixture
	form     event.EventFormView
	newcomer uuid.UUID
}

func newTeamMoveFixture(t *testing.T, review eventFormModel.Review) *teamMoveFixture {
	t.Helper()
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	form, err := f.uc.CreateEventForm(ctx, f.eventID, proofForm())
	require.NoError(t, err)
	require.NoError(t, f.uc.AssignEventForm(ctx, f.eventID, form.ID, event.CreateEventFormAssignmentInput{Enabled: true, BlocksEnabled: yes(), Rule: eventFormModel.Assignment{
		Trigger: eventFormModel.TriggerManual, Audience: eventFormModel.Audience{Kind: eventFormModel.AudienceSelectedUsers, UserIDs: []uuid.UUID{f.captainID}},
		Presentation: eventFormModel.PresentationTask, Review: review, Subject: eventFormModel.SubjectTeam}}))
	var newcomer uuid.UUID
	require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT captain_id FROM event_teams WHERE id = $1`, f.redID).Scan(&newcomer))
	_, err = f.db.Pool.Exec(ctx, `INSERT INTO event_participants (event_id, user_id, status, created_at) VALUES ($1, $2, $3, now())`, f.eventID, newcomer, int16(participantModel.StatusApproved))
	require.NoError(t, err)
	return &teamMoveFixture{flagAttemptFixture: f, form: form, newcomer: newcomer}
}

func (m *teamMoveFixture) move(t *testing.T, user, team uuid.UUID) {
	t.Helper()
	var teamArg any
	if team != uuid.Nil {
		teamArg = team
	}
	_, err := m.db.Pool.Exec(context.Background(), `UPDATE event_participants SET team_id = $3, team_role = CASE WHEN $3::uuid IS NULL THEN NULL ELSE 1 END WHERE event_id = $1 AND user_id = $2`, m.eventID, user, teamArg)
	require.NoError(t, err)
}

func (m *teamMoveFixture) state(t *testing.T, user uuid.UUID) (state string, answeredBy *uuid.UUID, exists bool) {
	t.Helper()
	err := m.db.Pool.QueryRow(context.Background(), `SELECT d.state, d.answered_by FROM event_form_deliveries d JOIN event_form_versions v ON v.id = d.form_version_id WHERE v.form_id = $1 AND d.user_id = $2`, m.form.ID, user).Scan(&state, &answeredBy)
	return state, answeredBy, err == nil
}

func (m *teamMoveFixture) requireState(t *testing.T, user uuid.UUID, want eventFormModel.State, message string) {
	t.Helper()
	state, _, exists := m.state(t, user)
	require.True(t, exists, message+": there is a delivery")
	require.Equal(t, string(want), state, message)
}

// answerAndSettle: the captain answers and the organiser takes the decision (empty: stays as it is).
func (m *teamMoveFixture) teamSettled(t *testing.T, action event.ReviewAction) {
	t.Helper()
	require.NoError(t, m.answerAs(m.form, m.captainID, "https://example.test/team"))
	if action != "" {
		_, err := m.uc.ReviewEventFormDelivery(context.Background(), m.eventID, m.form.ID, m.captainID, action, "because", m.ownerID)
		require.NoError(t, err)
	}
}

// A person who joins a team whose answer was accepted has it accepted, and cannot answer for the team again.
func TestRequirementTeamMove_JoinAcceptedTeamTakesItsState(t *testing.T) {
	m := newTeamMoveFixture(t, eventFormModel.ReviewOrganiser)
	m.teamSettled(t, event.ReviewAccept)
	m.move(t, m.newcomer, m.blueID)
	m.requireState(t, m.newcomer, eventFormModel.StateAccepted, "the newcomer has what the team has")
	require.ErrorIs(t, m.answerAs(m.form, m.newcomer, "https://example.test/mine"), participantModel.ErrEventFormAnswerLocked.Err())
	m.requireState(t, m.captainID, eventFormModel.StateAccepted, "the team keeps what it had")
}

func TestRequirementTeamMove_JoinTeamWaitingForACheckTakesItsState(t *testing.T) {
	m := newTeamMoveFixture(t, eventFormModel.ReviewOrganiser)
	m.teamSettled(t, "")
	m.move(t, m.newcomer, m.blueID)
	m.requireState(t, m.newcomer, eventFormModel.StateSubmitted, "it waits for the check like the team")
	require.ErrorIs(t, m.answerAs(m.form, m.newcomer, "x"), participantModel.ErrEventFormAnswerLocked.Err())
}

func TestRequirementTeamMove_JoinWaivedTeamTakesItsState(t *testing.T) {
	m := newTeamMoveFixture(t, eventFormModel.ReviewOrganiser)
	m.teamSettled(t, event.ReviewWaive)
	m.move(t, m.newcomer, m.blueID)
	m.requireState(t, m.newcomer, eventFormModel.StateWaived, "the waiver is the team's")
}

// An answer of a newcomer never takes back what the team has settled, even from a delivery of their own that was pending.
func TestRequirementTeamMove_NewcomersAnswerNeverTakesTheTeamBack(t *testing.T) {
	m := newTeamMoveFixture(t, "")
	ctx := context.Background()
	m.teamSettled(t, "")
	m.requireState(t, m.captainID, eventFormModel.StateAccepted, "an answer without a check is accepted")
	// the newcomer had a delivery of their own, still pending
	var versionID, assignmentID uuid.UUID
	require.NoError(t, m.db.Pool.QueryRow(ctx, `SELECT d.form_version_id, d.assignment_id FROM event_form_deliveries d WHERE d.user_id = $1`, m.captainID).Scan(&versionID, &assignmentID))
	created, err := eventFormRepo.New(m.db.Queries).CreateDelivery(ctx, eventFormRepo.Delivery{FormVersionID: versionID, UserID: m.newcomer, AssignmentID: assignmentID, Presentation: eventFormModel.PresentationTask})
	require.NoError(t, err)
	require.True(t, created)
	m.requireState(t, m.newcomer, eventFormModel.StatePending, "their own delivery waits")
	m.move(t, m.newcomer, m.blueID)
	m.requireState(t, m.newcomer, eventFormModel.StateAccepted, "joining gives them the state of the team")

	// the guard itself: even a delivery that is behind cannot pull the team back
	_, err = m.db.Pool.Exec(ctx, `UPDATE event_form_deliveries SET state = 'pending', completed_at = NULL, submitted_at = NULL WHERE user_id = $1`, m.newcomer)
	require.NoError(t, err)
	require.NoError(t, eventFormRepo.New(m.db.Queries).PropagateToTeam(ctx, versionID, m.newcomer))
	m.requireState(t, m.captainID, eventFormModel.StateAccepted, "the team keeps what it had")
}

// Leaving: what came from the team goes, what the person answered themselves stays.
func TestRequirementTeamMove_LeavingKeepsNothingOfTheTeam(t *testing.T) {
	m := newTeamMoveFixture(t, eventFormModel.ReviewOrganiser)
	m.teamSettled(t, event.ReviewAccept)
	member := m.secondMember(t)
	m.requireState(t, member, eventFormModel.StateAccepted, "a member has the state of the team")
	m.move(t, member, uuid.Nil)
	m.requireState(t, member, eventFormModel.StatePending, "alone, they have nothing of the team's answer")
	m.move(t, m.captainID, uuid.Nil)
	m.requireState(t, m.captainID, eventFormModel.StateAccepted, "the one who answered keeps their own")
}

// A replacement of a person and a move to another team follow the same rule.
func TestRequirementTeamMove_ReplacementAndMove(t *testing.T) {
	m := newTeamMoveFixture(t, eventFormModel.ReviewOrganiser)
	m.teamSettled(t, event.ReviewAccept)
	member := m.secondMember(t)
	// the member is replaced by the newcomer
	m.move(t, member, uuid.Nil)
	m.move(t, m.newcomer, m.blueID)
	m.requireState(t, member, eventFormModel.StatePending, "the one who left")
	m.requireState(t, m.newcomer, eventFormModel.StateAccepted, "the one who came")
	// the newcomer moves to the small team, which has no such requirement: nothing is carried over
	m.move(t, m.newcomer, m.smallID)
	m.requireState(t, m.newcomer, eventFormModel.StatePending, "the answer of the old team does not travel")
}

// A join and an answer at the same moment: everybody ends in one state, the newcomer never stays behind.
func TestRequirementTeamMove_RaceJoinWithAnAnswer(t *testing.T) {
	for round := 0; round < 6; round++ {
		m := newTeamMoveFixture(t, eventFormModel.ReviewOrganiser)
		var wg sync.WaitGroup
		var answerErr error
		wg.Add(2)
		go func() { defer wg.Done(); answerErr = m.answerAs(m.form, m.captainID, "https://example.test/team") }()
		go func() { defer wg.Done(); m.move(t, m.newcomer, m.blueID) }()
		wg.Wait()
		require.NoError(t, answerErr)
		m.requireState(t, m.captainID, eventFormModel.StateSubmitted, "round")
		m.requireState(t, m.newcomer, eventFormModel.StateSubmitted, "the newcomer is not left behind")
	}
}

// A join and the decision of the organiser at the same moment: the newcomer has the decision too.
func TestRequirementTeamMove_RaceJoinWithADecision(t *testing.T) {
	for round := 0; round < 6; round++ {
		m := newTeamMoveFixture(t, eventFormModel.ReviewOrganiser)
		m.teamSettled(t, "")
		var wg sync.WaitGroup
		var reviewErr error
		wg.Add(2)
		go func() {
			defer wg.Done()
			_, reviewErr = m.uc.ReviewEventFormDelivery(context.Background(), m.eventID, m.form.ID, m.captainID, event.ReviewAccept, "", m.ownerID)
		}()
		go func() { defer wg.Done(); m.move(t, m.newcomer, m.blueID) }()
		wg.Wait()
		require.NoError(t, reviewErr)
		m.requireState(t, m.captainID, eventFormModel.StateAccepted, "round")
		m.requireState(t, m.newcomer, eventFormModel.StateAccepted, "the newcomer has the decision")
	}
}
