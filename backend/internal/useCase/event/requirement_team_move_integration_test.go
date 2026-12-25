package event_test

import (
	"context"
	"encoding/json"
	"strings"
	"sync"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventFormRepo"
	eventFormModel "github.com/cybericebox/platform/backend/internal/model/eventForm"
	participantModel "github.com/cybericebox/platform/backend/internal/model/participant"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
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

// Leaving: whatever the person had of the team goes, the author of the answer too; the answer itself stays with the team.
func TestRequirementTeamMove_LeavingKeepsNothingOfTheTeam(t *testing.T) {
	m := newTeamMoveFixture(t, eventFormModel.ReviewOrganiser)
	m.teamSettled(t, event.ReviewAccept)
	member := m.secondMember(t)
	m.requireState(t, member, eventFormModel.StateAccepted, "a member has the state of the team")
	m.move(t, member, uuid.Nil)
	m.requireState(t, member, eventFormModel.StatePending, "alone, they have nothing of the team's answer")
	m.move(t, m.captainID, uuid.Nil)
	m.requireState(t, m.captainID, eventFormModel.StatePending, "the author too: the state is the team's, not theirs")
	require.Equal(t, "https://example.test/team", m.answerText(t, m.captainID, m.blueID), "the answer stays with the team it was written for")
}

// A replacement of a person and a move to a team without the requirement follow the same rule.
func TestRequirementTeamMove_ReplacementAndMove(t *testing.T) {
	m := newTeamMoveFixture(t, eventFormModel.ReviewOrganiser)
	m.teamSettled(t, event.ReviewAccept)
	member := m.secondMember(t)
	m.move(t, member, uuid.Nil)
	m.move(t, m.newcomer, m.blueID)
	m.requireState(t, member, eventFormModel.StatePending, "the one who left")
	m.requireState(t, m.newcomer, eventFormModel.StateAccepted, "the one who came")
	m.move(t, m.newcomer, m.smallID)
	m.requireState(t, m.newcomer, eventFormModel.StatePending, "the answer of the old team does not travel")
}

// two teams that both have the requirement: Blue (the captain is its author) and Red (the red captain is a member).
type twoTeamFixture struct {
	*teamMoveFixture
	redMember    uuid.UUID
	third        uuid.UUID
	memberOfBlue uuid.UUID
}

func newTwoTeamFixture(t *testing.T, review eventFormModel.Review) *twoTeamFixture {
	t.Helper()
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	var redMember, third uuid.UUID
	require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT captain_id FROM event_teams WHERE id = $1`, f.redID).Scan(&redMember))
	require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT captain_id FROM event_teams WHERE id = $1`, f.smallID).Scan(&third))
	for _, user := range []uuid.UUID{redMember, third} {
		_, err := f.db.Pool.Exec(ctx, `INSERT INTO event_participants (event_id, user_id, status, created_at) VALUES ($1, $2, $3, now())`, f.eventID, user, int16(participantModel.StatusApproved))
		require.NoError(t, err)
	}
	m := &teamMoveFixture{flagAttemptFixture: f, newcomer: redMember}
	m.move(t, redMember, f.redID)
	form, err := f.uc.CreateEventForm(ctx, f.eventID, proofForm())
	require.NoError(t, err)
	require.NoError(t, f.uc.AssignEventForm(ctx, f.eventID, form.ID, event.CreateEventFormAssignmentInput{Enabled: true, BlocksEnabled: yes(), Rule: eventFormModel.Assignment{
		Trigger: eventFormModel.TriggerManual, Audience: eventFormModel.Audience{Kind: eventFormModel.AudienceSelectedUsers, UserIDs: []uuid.UUID{f.captainID, redMember}},
		Presentation: eventFormModel.PresentationTask, Review: review, Subject: eventFormModel.SubjectTeam}}))
	m.form = form
	return &twoTeamFixture{teamMoveFixture: m, redMember: redMember, third: third}
}

func (m *teamMoveFixture) answerText(t *testing.T, user, team uuid.UUID) string {
	t.Helper()
	var raw []byte
	err := m.db.Pool.QueryRow(context.Background(), `SELECT answers FROM event_form_answers WHERE form_version_id = $1 AND user_id = $2 AND team_id = $3`, m.form.CurrentVersionID, user, team).Scan(&raw)
	if err != nil {
		return ""
	}
	var values map[string]any
	require.NoError(t, json.Unmarshal(raw, &values))
	text, _ := values["link"].(string)
	return text
}

// Blue answers and is accepted; Red is in the given state; then the author of Blue's answer moves to Red.
func (tt *twoTeamFixture) authorMovesToRed(t *testing.T, redState eventFormModel.State) {
	t.Helper()
	tt.memberOfBlue = tt.secondMember(t)
	require.NoError(t, tt.answerAs(tt.form, tt.captainID, "text of Blue"))
	_, err := tt.uc.ReviewEventFormDelivery(context.Background(), tt.eventID, tt.form.ID, tt.captainID, event.ReviewAccept, "", tt.ownerID)
	require.NoError(t, err)
	switch redState {
	case eventFormModel.StateReturned, eventFormModel.StateAccepted:
		require.NoError(t, tt.answerAs(tt.form, tt.redMember, "text of Red"))
		action := event.ReviewReturn
		if redState == eventFormModel.StateAccepted {
			action = event.ReviewAccept
		}
		_, err = tt.uc.ReviewEventFormDelivery(context.Background(), tt.eventID, tt.form.ID, tt.redMember, action, "again", tt.ownerID)
		require.NoError(t, err)
	}
	tt.move(t, tt.captainID, tt.redID)
}

func (tt *twoTeamFixture) requireAuthorTookRedsState(t *testing.T, redState eventFormModel.State) {
	t.Helper()
	tt.requireState(t, tt.captainID, redState, "the author has the state of the team they came to, not their old one")
	tt.requireState(t, tt.redMember, redState, "Red has what it had")
	tt.requireState(t, tt.memberOfBlue, eventFormModel.StateAccepted, "Blue keeps its accepted answer")
	require.Equal(t, "text of Blue", tt.answerText(t, tt.captainID, tt.blueID), "the text accepted for Blue is still there")
}

// The author of an accepted answer moves to a team that has not answered, was returned, or was accepted.
func TestRequirementTeamMove_AuthorMovesToAnotherTeam(t *testing.T) {
	for _, redState := range []eventFormModel.State{eventFormModel.StatePending, eventFormModel.StateReturned, eventFormModel.StateAccepted} {
		t.Run(string(redState), func(t *testing.T) {
			tt := newTwoTeamFixture(t, eventFormModel.ReviewOrganiser)
			tt.authorMovesToRed(t, redState)
			tt.requireAuthorTookRedsState(t, redState)
			// a third person joins Red afterwards: they have the state of Red, never the accepted answer of Blue
			tt.move(t, tt.third, tt.redID)
			tt.requireState(t, tt.third, redState, "the one who joins next copies the team, not the author")
		})
	}
}

// The author answers again in the new team: the text accepted for the old team is not overwritten, and the move back finds it.
func TestRequirementTeamMove_AnswerInTheNewTeamLeavesTheOldOne(t *testing.T) {
	tt := newTwoTeamFixture(t, eventFormModel.ReviewOrganiser)
	tt.authorMovesToRed(t, eventFormModel.StateReturned)
	require.NoError(t, tt.answerAs(tt.form, tt.captainID, "text of the author for Red"))
	require.Equal(t, "text of the author for Red", tt.answerText(t, tt.captainID, tt.redID))
	require.Equal(t, "text of Blue", tt.answerText(t, tt.captainID, tt.blueID), "Blue stands on its own answer")
	tt.requireState(t, tt.memberOfBlue, eventFormModel.StateAccepted, "Blue is untouched")
	answers, err := tt.uc.ListEventFormAnswers(context.Background(), tt.eventID, tt.form.ID)
	require.NoError(t, err)
	teams := map[uuid.UUID]string{}
	for _, answer := range answers {
		if answer.UserID == tt.captainID && answer.TeamID != nil {
			text, _ := answer.Answers["link"].(string)
			teams[*answer.TeamID] = text
		}
	}
	require.Equal(t, map[uuid.UUID]string{tt.blueID: "text of Blue", tt.redID: "text of the author for Red"}, teams, "the organiser sees both, each for its team")

	// back to Blue: Blue's state and answer, Red keeps its own
	tt.move(t, tt.captainID, tt.blueID)
	tt.requireState(t, tt.captainID, eventFormModel.StateAccepted, "back in Blue: Blue's state")
	tt.requireState(t, tt.redMember, eventFormModel.StateSubmitted, "Red keeps what it settled")
}

// The moderators' team (hidden, no requirement) takes nothing from a person and gives nothing back.
func TestRequirementTeamMove_ModeratorsTeam(t *testing.T) {
	m := newTeamMoveFixture(t, eventFormModel.ReviewOrganiser)
	m.teamSettled(t, event.ReviewAccept)
	member := m.secondMember(t) // the team keeps its state through the members who stay
	var moderators uuid.UUID
	require.NoError(t, m.db.Pool.QueryRow(context.Background(), `SELECT id FROM event_teams WHERE event_id = $1 AND moderators`, m.eventID).Scan(&moderators))
	m.move(t, m.captainID, moderators)
	m.requireState(t, m.captainID, eventFormModel.StatePending, "nothing of the team goes to the moderators' team")
	m.requireState(t, member, eventFormModel.StateAccepted, "the team stands")
	m.move(t, m.captainID, m.blueID)
	m.requireState(t, m.captainID, eventFormModel.StateAccepted, "and the way back is the team's state")
}

// A move and the decision of the organiser at the same moment: the one who left carries nothing of it away.
func TestRequirementTeamMove_RaceMoveWithADecision(t *testing.T) {
	for round := 0; round < 6; round++ {
		tt := newTwoTeamFixture(t, eventFormModel.ReviewOrganiser)
		member := tt.secondMember(t)
		require.NoError(t, tt.answerAs(tt.form, tt.captainID, "text of Blue"))
		var wg sync.WaitGroup
		var reviewErr error
		wg.Add(2)
		go func() {
			defer wg.Done()
			_, reviewErr = tt.uc.ReviewEventFormDelivery(context.Background(), tt.eventID, tt.form.ID, tt.captainID, event.ReviewAccept, "", tt.ownerID)
		}()
		go func() { defer wg.Done(); tt.move(t, member, tt.redID) }()
		wg.Wait()
		require.NoError(t, reviewErr)
		tt.requireState(t, tt.captainID, eventFormModel.StateAccepted, "Blue is accepted")
		tt.requireState(t, member, eventFormModel.StatePending, "the one who moved has Red's state, not Blue's")
	}
}

// A move and an answer at the same moment: the one who moved has the state of the team they came to.
func TestRequirementTeamMove_RaceMoveWithAnAnswer(t *testing.T) {
	for round := 0; round < 6; round++ {
		tt := newTwoTeamFixture(t, eventFormModel.ReviewOrganiser)
		member := tt.secondMember(t)
		var wg sync.WaitGroup
		var answerErr error
		wg.Add(2)
		go func() { defer wg.Done(); answerErr = tt.answerAs(tt.form, tt.captainID, "text of Blue") }()
		go func() { defer wg.Done(); tt.move(t, member, tt.redID) }()
		wg.Wait()
		require.NoError(t, answerErr)
		tt.requireState(t, tt.captainID, eventFormModel.StateSubmitted, "Blue's answer waits")
		tt.requireState(t, member, eventFormModel.StatePending, "the one who moved is Red's, and Red has not answered")
	}
}

// The files of a team's answer stay with the team: another answer of the same person for another team does not release them.
func TestRequirementTeamMove_FilesStayWithTheTeam(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	uc := f.withMedia(t)
	var redMember uuid.UUID
	require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT captain_id FROM event_teams WHERE id = $1`, f.redID).Scan(&redMember))
	_, err := f.db.Pool.Exec(ctx, `INSERT INTO event_participants (event_id, user_id, status, created_at) VALUES ($1, $2, $3, now())`, f.eventID, redMember, int16(participantModel.StatusApproved))
	require.NoError(t, err)
	form, err := uc.CreateEventForm(ctx, f.eventID, fileForm("proof", true))
	require.NoError(t, err)
	require.NoError(t, uc.AssignEventForm(ctx, f.eventID, form.ID, event.CreateEventFormAssignmentInput{Enabled: true, BlocksEnabled: yes(), Rule: eventFormModel.Assignment{
		Trigger: eventFormModel.TriggerManual, Audience: eventFormModel.Audience{Kind: eventFormModel.AudienceSelectedUsers, UserIDs: []uuid.UUID{f.captainID}},
		Presentation: eventFormModel.PresentationTask, Review: eventFormModel.ReviewOrganiser, Subject: eventFormModel.SubjectTeam}}))
	upload := func(user uuid.UUID) event.AnswerFileView {
		view, uploadErr := uc.UploadOwnFormAnswerFile(ctx, f.eventID, form.ID, user, "proof", "id.pdf", strings.NewReader(pdfBody))
		require.NoError(t, uploadErr)
		return view
	}
	first := upload(f.captainID)
	require.NoError(t, uc.SubmitEventFormResponse(ctx, f.eventID, form.ID, f.captainID, event.SubmitEventFormResponseInput{FormVersionID: form.CurrentVersionID, Answers: map[string]any{"proof": map[string]any{"id": first.ID.String()}}}))
	ownerBlue := eventFormModel.FormAnswerOwner(form.ID, f.blueID)
	var owner uuid.UUID
	require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT owner_id FROM event_answer_files WHERE file_id = $1`, first.ID).Scan(&owner))
	require.Equal(t, ownerBlue, owner, "the file belongs to the team")

	// the author moves to Red and answers there with a file of their own
	_, err = f.db.Pool.Exec(ctx, `UPDATE event_participants SET team_id = $3, team_role = 1 WHERE event_id = $1 AND user_id = $2`, f.eventID, f.captainID, f.redID)
	require.NoError(t, err)
	second := upload(f.captainID)
	require.NoError(t, uc.SubmitEventFormResponse(ctx, f.eventID, form.ID, f.captainID, event.SubmitEventFormResponseInput{FormVersionID: form.CurrentVersionID, Answers: map[string]any{"proof": map[string]any{"id": second.ID.String()}}}))
	var left int
	require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT count(*) FROM event_answer_files WHERE file_id = $1 AND owner_id = $2 AND attached_at IS NOT NULL`, first.ID, ownerBlue).Scan(&left))
	require.Equal(t, 1, left, "Blue's file is still Blue's")
	require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT owner_id FROM event_answer_files WHERE file_id = $1`, second.ID).Scan(&owner))
	require.Equal(t, eventFormModel.FormAnswerOwner(form.ID, f.redID), owner, "the new file belongs to Red")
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
