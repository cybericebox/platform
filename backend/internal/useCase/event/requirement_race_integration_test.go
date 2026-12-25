package event_test

import (
	"context"
	"encoding/json"
	"sync"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	eventFormModel "github.com/cybericebox/platform/backend/internal/model/eventForm"
	participantModel "github.com/cybericebox/platform/backend/internal/model/participant"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

func (f *flagAttemptFixture) storedLink(t *testing.T, formVersionID, userID uuid.UUID) string {
	t.Helper()
	var raw []byte
	err := f.db.Pool.QueryRow(context.Background(), `SELECT answers FROM event_form_answers WHERE form_version_id = $1 AND user_id = $2`, formVersionID, userID).Scan(&raw)
	if err != nil {
		return ""
	}
	var values map[string]any
	require.NoError(t, json.Unmarshal(raw, &values))
	link, _ := values["link"].(string)
	return link
}

func (f *flagAttemptFixture) raceForm(t *testing.T, subject eventFormModel.Subject) event.EventFormView {
	t.Helper()
	ctx := context.Background()
	form, err := f.uc.CreateEventForm(ctx, f.eventID, proofForm())
	require.NoError(t, err)
	yes := true
	require.NoError(t, f.uc.AssignEventForm(ctx, f.eventID, form.ID, event.CreateEventFormAssignmentInput{Enabled: true, BlocksEnabled: &yes, Rule: eventFormModel.Assignment{
		Trigger: eventFormModel.TriggerManual, Audience: eventFormModel.Audience{Kind: eventFormModel.AudienceSelectedUsers, UserIDs: []uuid.UUID{f.captainID}},
		Presentation: eventFormModel.PresentationTask, Review: eventFormModel.ReviewOrganiser, Subject: subject}}))
	return form
}

func (f *flagAttemptFixture) answerAs(form event.EventFormView, user uuid.UUID, link string) error {
	return f.uc.SubmitEventFormResponse(context.Background(), f.eventID, form.ID, user, event.SubmitEventFormResponseInput{FormVersionID: form.CurrentVersionID, Answers: map[string]any{"link": link}})
}

// The decision of the organiser and a new answer at the same moment: what was accepted is what the organiser saw.
func TestRequirementRace_AnAcceptedAnswerIsNotReplaced(t *testing.T) {
	for round := 0; round < 8; round++ {
		f := newFlagAttemptFixture(t)
		ctx := context.Background()
		form := f.raceForm(t, eventFormModel.SubjectPerson)
		require.NoError(t, f.answerAs(form, f.captainID, "https://example.test/first"))
		_, err := f.uc.ReviewEventFormDelivery(ctx, f.eventID, form.ID, f.captainID, event.ReviewReturn, "again", f.ownerID)
		require.NoError(t, err)

		var wg sync.WaitGroup
		var submitErr, acceptErr error
		wg.Add(2)
		go func() { defer wg.Done(); submitErr = f.answerAs(form, f.captainID, "https://example.test/second") }()
		go func() {
			defer wg.Done()
			_, acceptErr = f.uc.ReviewEventFormDelivery(ctx, f.eventID, form.ID, f.captainID, event.ReviewAccept, "", f.ownerID)
		}()
		wg.Wait()
		d := f.deliveryOf(t, form.ID)
		stored := f.storedLink(t, form.CurrentVersionID, f.captainID)
		switch {
		case submitErr == nil && acceptErr == nil:
			require.Equal(t, eventFormModel.StateAccepted, d.State)
			require.Equal(t, "https://example.test/second", stored, "the accepted answer is the one stored")
		case submitErr == nil:
			require.ErrorIs(t, acceptErr, participantModel.ErrEventFormReviewTransition.Err())
			require.Equal(t, eventFormModel.StateSubmitted, d.State)
			require.Equal(t, "https://example.test/second", stored)
		default:
			t.Fatalf("the answer after a return must be taken: %v", submitErr)
		}
	}
}

// Two answers of one person at the same moment: one is taken, the other is refused and leaves nothing behind.
func TestRequirementRace_TwoAnswersOfOnePersonTakeOne(t *testing.T) {
	f := newFlagAttemptFixture(t)
	form := f.raceForm(t, eventFormModel.SubjectPerson)
	var wg sync.WaitGroup
	errs := make([]error, 2)
	links := []string{"https://example.test/a", "https://example.test/b"}
	for i := range links {
		wg.Add(1)
		go func() { defer wg.Done(); errs[i] = f.answerAs(form, f.captainID, links[i]) }()
	}
	wg.Wait()
	winner := -1
	for i, err := range errs {
		if err == nil {
			require.Equal(t, -1, winner, "only one answer is taken")
			winner = i
		} else {
			require.ErrorIs(t, err, participantModel.ErrEventFormAnswerLocked.Err())
		}
	}
	require.NotEqual(t, -1, winner)
	require.Equal(t, links[winner], f.storedLink(t, form.CurrentVersionID, f.captainID))
}

// Two members of a team answer at the same moment: the team has one answer, the one of the member who is named as its author.
func TestRequirementRace_TwoMembersOfATeamTakeOneAnswer(t *testing.T) {
	f := newFlagAttemptFixture(t)
	member := f.secondMember(t)
	form := f.raceForm(t, eventFormModel.SubjectTeam)
	users := []uuid.UUID{f.captainID, member}
	var wg sync.WaitGroup
	errs := make([]error, 2)
	for i := range users {
		wg.Add(1)
		go func() {
			defer wg.Done()
			errs[i] = f.answerAs(form, users[i], "https://example.test/by-"+users[i].String())
		}()
	}
	wg.Wait()
	winner := -1
	for i, err := range errs {
		if err == nil {
			require.Equal(t, -1, winner, "only one answer is taken")
			winner = i
		} else {
			require.ErrorIs(t, err, participantModel.ErrEventFormAnswerLocked.Err())
		}
	}
	require.NotEqual(t, -1, winner)
	d, _ := f.deliveryFor(t, form.ID, f.captainID)
	require.NotNil(t, d.AnsweredBy)
	require.Equal(t, users[winner], *d.AnsweredBy)
	require.Equal(t, "https://example.test/by-"+users[winner].String(), f.storedLink(t, form.CurrentVersionID, users[winner]))
	require.Empty(t, f.storedLink(t, form.CurrentVersionID, users[1-winner]), "the refused answer leaves nothing")
}
