package event_test

import (
	"context"
	"encoding/json"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventFormRepo"
	eventContentModel "github.com/cybericebox/platform/backend/internal/model/eventContent"
	eventFormModel "github.com/cybericebox/platform/backend/internal/model/eventForm"
	participantModel "github.com/cybericebox/platform/backend/internal/model/participant"
	signalModel "github.com/cybericebox/platform/backend/internal/model/signal"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// secondMember puts another person into the captain's team.
func (f *flagAttemptFixture) secondMember(t *testing.T) uuid.UUID {
	t.Helper()
	// A person of their own: the owner decides on requirements and never sits in the team they review.
	var member uuid.UUID
	require.NoError(t, f.db.Pool.QueryRow(context.Background(), `INSERT INTO users SELECT (jsonb_populate_record(NULL::users, to_jsonb(u) || jsonb_build_object('id', gen_random_uuid(), 'email', 'second-member@fair.test'))).* FROM users u WHERE u.id = $1 RETURNING id`, f.ownerID).Scan(&member))
	_, err := f.db.Pool.Exec(context.Background(), `INSERT INTO event_participants (event_id, user_id, status, created_at, team_id, team_role)
		VALUES ($1, $2, $3, now(), $4, 1)`, f.eventID, member, int16(participantModel.StatusApproved), f.blueID)
	require.NoError(t, err)
	return member
}

func (f *flagAttemptFixture) deliveryFor(t *testing.T, formID, userID uuid.UUID) (event.EventFormDeliveryView, bool) {
	t.Helper()
	list, err := f.uc.ListEventFormDeliveries(context.Background(), f.eventID, formID)
	require.NoError(t, err)
	// The list has one row per team for a requirement of a team: a member's delivery is shown by the row of the team.
	var hasDelivery bool
	var teamID *uuid.UUID
	require.NoError(t, f.db.Pool.QueryRow(context.Background(), `SELECT EXISTS (SELECT 1 FROM event_form_deliveries d JOIN event_form_versions v ON v.id = d.form_version_id
		WHERE v.form_id = $1 AND d.user_id = $2), (SELECT team_id FROM event_participants WHERE event_id = $3 AND user_id = $2)`, formID, userID, f.eventID).Scan(&hasDelivery, &teamID))
	if !hasDelivery {
		return event.EventFormDeliveryView{}, false
	}
	for _, d := range list {
		if d.UserID == userID || (d.TeamID != nil && teamID != nil && *d.TeamID == *teamID) {
			return d, true
		}
	}
	return event.EventFormDeliveryView{}, false
}

func proofForm() event.CreateEventFormInput {
	return event.CreateEventFormInput{Title: "Team proof", Enabled: true, Required: true, Document: eventContentModel.Document{Blocks: []eventContentModel.Block{
		{ID: "q", Type: eventContentModel.BlockField, Key: "link", Label: "Link", Input: "text", Required: true}}}}
}

// A requirement of a team as a whole reaches every member; an answer and a decision on one delivery are the team's.
func TestRequirementTeam_AnAnswerAndADecisionAreTheTeams(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	member := f.secondMember(t)
	form, err := f.uc.CreateEventForm(ctx, f.eventID, proofForm())
	require.NoError(t, err)
	yes := true
	require.NoError(t, f.uc.AssignEventForm(ctx, f.eventID, form.ID, event.CreateEventFormAssignmentInput{Enabled: true, BlocksEnabled: &yes, Rule: eventFormModel.Assignment{
		Trigger: eventFormModel.TriggerManual, Audience: eventFormModel.Audience{Kind: eventFormModel.AudienceSelectedUsers, UserIDs: []uuid.UUID{f.captainID}},
		Presentation: eventFormModel.PresentationTask, Review: eventFormModel.ReviewOrganiser, Subject: eventFormModel.SubjectTeam}}))
	_, captainHas := f.deliveryFor(t, form.ID, f.captainID)
	_, memberHas := f.deliveryFor(t, form.ID, member)
	require.True(t, captainHas && memberHas, "every member of the team has the delivery")
	list, err := f.uc.ListEventFormDeliveries(ctx, f.eventID, form.ID)
	require.NoError(t, err)
	require.Len(t, list, 1, "the organiser sees the team once")
	require.NotNil(t, list[0].TeamID)
	require.Equal(t, f.blueID, *list[0].TeamID)
	require.Equal(t, 2, list[0].Members)

	require.NoError(t, f.uc.SubmitEventFormResponse(ctx, f.eventID, form.ID, member, event.SubmitEventFormResponseInput{FormVersionID: form.CurrentVersionID, Answers: map[string]any{"link": "https://example.test/a"}}))
	for _, user := range []uuid.UUID{f.captainID, member} {
		d, _ := f.deliveryFor(t, form.ID, user)
		require.Equal(t, eventFormModel.StateSubmitted, d.State, "the answer of one member is the team's")
		require.NotNil(t, d.AnsweredBy)
		require.Equal(t, member, *d.AnsweredBy)
	}
	require.ErrorIs(t, f.answer(form.ID, form.CurrentVersionID), participantModel.ErrEventFormAnswerLocked.Err(), "the captain does not answer again while it waits")

	_, err = f.uc.ReviewEventFormDelivery(ctx, f.eventID, form.ID, f.captainID, event.ReviewReturn, "wrong link", f.ownerID)
	require.NoError(t, err)
	for _, user := range []uuid.UUID{f.captainID, member} {
		d, _ := f.deliveryFor(t, form.ID, user)
		require.Equal(t, eventFormModel.StateReturned, d.State)
		require.Equal(t, "wrong link", d.ReturnReason)
	}
	require.NoError(t, f.answer(form.ID, form.CurrentVersionID), "any member answers again")
	_, err = f.uc.ReviewEventFormDelivery(ctx, f.eventID, form.ID, member, event.ReviewAccept, "", f.ownerID)
	require.NoError(t, err)
	for _, user := range []uuid.UUID{f.captainID, member} {
		d, _ := f.deliveryFor(t, form.ID, user)
		require.Equal(t, eventFormModel.StateAccepted, d.State)
		require.NotNil(t, d.CompletedAt)
	}
}

// A member who joins the team after it answered takes the state of the team.
func TestRequirementTeam_ALateMemberTakesTheTeamsState(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	member := f.secondMember(t)
	form, err := f.uc.CreateEventForm(ctx, f.eventID, proofForm())
	require.NoError(t, err)
	yes := true
	require.NoError(t, f.uc.AssignEventForm(ctx, f.eventID, form.ID, event.CreateEventFormAssignmentInput{Enabled: true, BlocksEnabled: &yes, Rule: eventFormModel.Assignment{
		Trigger: eventFormModel.TriggerManual, Audience: eventFormModel.Audience{Kind: eventFormModel.AudienceSelectedUsers, UserIDs: []uuid.UUID{f.captainID}},
		Presentation: eventFormModel.PresentationTask, Subject: eventFormModel.SubjectTeam}}))
	_, err = f.db.Pool.Exec(ctx, `DELETE FROM event_form_deliveries WHERE user_id = $1`, member)
	require.NoError(t, err)
	require.NoError(t, f.answer(form.ID, form.CurrentVersionID))
	_, has := f.deliveryFor(t, form.ID, member)
	require.False(t, has)

	var assignmentID uuid.UUID
	require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT id FROM event_form_assignments WHERE form_id = $1`, form.ID).Scan(&assignmentID))
	created, err := eventFormRepo.New(f.db.Queries).CreateDelivery(ctx, eventFormRepo.Delivery{FormVersionID: form.CurrentVersionID, UserID: member, AssignmentID: assignmentID,
		Presentation: eventFormModel.PresentationTask, CreatedAt: time.Now().UTC(), ForTeam: true})
	require.NoError(t, err)
	require.True(t, created)
	d, _ := f.deliveryFor(t, form.ID, member)
	require.Equal(t, eventFormModel.StateAccepted, d.State, "the team had answered")
	require.NotNil(t, d.CompletedAt)
}

// The audience "by an answer" reaches the people whose registration answer meets the condition; the trigger "after approval"
// is a rule of its own.
func TestRequirement_AudienceByAnAnswerAndTheTriggerAfterApproval(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	other := f.secondMember(t)
	f.sensitiveData(t) // the captain's registration answer: city Kyiv
	_, err := f.db.Pool.Exec(ctx, `INSERT INTO event_form_answers (event_id, user_id, form_version_id, answers, submitted_at)
		SELECT event_id, $2, form_version_id, '{"city":"Lviv"}'::jsonb, submitted_at FROM event_form_answers WHERE user_id = $1`, f.captainID, other)
	require.NoError(t, err)
	form, err := f.uc.CreateEventForm(ctx, f.eventID, proofForm())
	require.NoError(t, err)
	rule := eventFormModel.Assignment{Trigger: eventFormModel.TriggerManual, Presentation: eventFormModel.PresentationTask,
		Audience: eventFormModel.Audience{Kind: eventFormModel.AudienceByAnswer, Answer: &eventFormModel.AnswerCondition{Key: "city", Op: eventFormModel.ConditionEquals, Value: "Kyiv"}}}
	require.NoError(t, f.uc.AssignEventForm(ctx, f.eventID, form.ID, event.CreateEventFormAssignmentInput{Enabled: true, Rule: rule}))
	_, kyiv := f.deliveryFor(t, form.ID, f.captainID)
	_, lviv := f.deliveryFor(t, form.ID, other)
	require.True(t, kyiv, "the answer meets the condition")
	require.False(t, lviv, "the other answer does not")

	rule.Trigger = eventFormModel.TriggerAfterApproval
	require.NoError(t, f.uc.AssignEventForm(ctx, f.eventID, form.ID, event.CreateEventFormAssignmentInput{Enabled: true, Rule: rule}), "made now, delivered when a person is approved")
}

// The trigger after approval: the signal of an approved registration delivers the form to that person only.
func TestRequirementAfterApproval_TheSignalDeliversToTheApprovedPerson(t *testing.T) {
	f := newFlagAttemptFixture(t)
	no := false // the captain is approved already: this test is about the signal, not about those who passed before
	ctx := context.Background()
	form, err := f.uc.CreateEventForm(ctx, f.eventID, proofForm())
	require.NoError(t, err)
	require.NoError(t, f.uc.AssignEventForm(ctx, f.eventID, form.ID, event.CreateEventFormAssignmentInput{Enabled: true, Rule: eventFormModel.Assignment{
		Trigger: eventFormModel.TriggerAfterApproval, Audience: eventFormModel.Audience{Kind: eventFormModel.AudienceSignalSubject},
		Presentation: eventFormModel.PresentationTask, Review: eventFormModel.ReviewOrganiser}, ForExisting: &no}))
	_, has := f.deliveryFor(t, form.ID, f.ownerID)
	require.False(t, has, "nothing is delivered before the approval")

	hook := event.NewFormDeliveryHook(event.NewFormDeliveryRepositoryStore(eventFormRepo.New(f.db.Queries), time.Now), signalModel.DefaultRegistry)
	payload, err := json.Marshal(signalModel.ParticipantPayload{ScopeEventID: f.eventID, SubjectUserID: f.ownerID})
	require.NoError(t, err)
	require.NoError(t, hook.Handle(ctx, signalModel.Signal{ID: uuid.Must(uuid.NewV7()), Type: signalModel.TypeParticipantApprovalRegistrationApproved, Payload: payload}))

	delivery, has := f.deliveryFor(t, form.ID, f.ownerID)
	require.True(t, has, "the approved person gets the form")
	require.Equal(t, eventFormModel.StatePending, delivery.State)
	_, has = f.deliveryFor(t, form.ID, f.captainID)
	require.False(t, has, "nobody else does")
}
