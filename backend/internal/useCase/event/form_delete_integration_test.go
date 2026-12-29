package event_test

import (
	"context"
	"sync"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	eventFormModel "github.com/cybericebox/platform/backend/internal/model/eventForm"
	participantModel "github.com/cybericebox/platform/backend/internal/model/participant"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

func givenForm(t *testing.T, f *flagAttemptFixture) event.EventFormView {
	t.Helper()
	ctx := context.Background()
	form, err := f.uc.CreateEventForm(ctx, f.eventID, proofForm())
	require.NoError(t, err)
	require.NoError(t, f.uc.AssignEventForm(ctx, f.eventID, form.ID, event.CreateEventFormAssignmentInput{Enabled: true, Rule: eventFormModel.Assignment{
		Trigger: eventFormModel.TriggerManual, Audience: eventFormModel.Audience{Kind: eventFormModel.AudienceSelectedUsers, UserIDs: []uuid.UUID{f.captainID}},
		Presentation: eventFormModel.PresentationTask}}))
	return form
}

func answer(f *flagAttemptFixture, form event.EventFormView) error {
	return f.uc.SubmitEventFormResponse(context.Background(), f.eventID, form.ID, f.captainID,
		event.SubmitEventFormResponseInput{FormVersionID: form.CurrentVersionID, Answers: map[string]any{"link": "https://example.test/a"}})
}

// A form nobody has answered goes with its rules and deliveries; one with an answer stays.
func TestAFormIsDeletedOnlyWhileNobodyAnsweredIt(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()

	unanswered := givenForm(t, f)
	require.NoError(t, f.uc.DeleteEventForm(ctx, f.eventID, unanswered.ID))
	forms, err := f.uc.ListEventForms(ctx, f.eventID)
	require.NoError(t, err)
	assert.Empty(t, forms)
	pending, err := f.uc.ListPendingEventForms(ctx, f.eventID, f.captainID)
	require.NoError(t, err)
	assert.Empty(t, pending, "what the form asked of a person goes with it")
	assert.ErrorIs(t, f.uc.DeleteEventForm(ctx, f.eventID, unanswered.ID), participantModel.ErrEventFormNotFound.Err())

	answered := givenForm(t, f)
	require.NoError(t, answer(f, answered))
	assert.ErrorIs(t, f.uc.DeleteEventForm(ctx, f.eventID, answered.ID), participantModel.ErrEventFormHasAnswers.Err())
	forms, err = f.uc.ListEventForms(ctx, f.eventID)
	require.NoError(t, err)
	require.Len(t, forms, 1)
	assert.True(t, forms[0].HasAnswers)
}

// An answer and a delete at the same moment: never an answer lost, never a form half gone.
func TestAFormAnsweredWhileItIsDeletedKeepsTheAnswerOrTakesNone(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	for range 10 {
		form := givenForm(t, f)
		var answered, deleted error
		var wg sync.WaitGroup
		wg.Add(2)
		go func() { defer wg.Done(); answered = answer(f, form) }()
		go func() { defer wg.Done(); deleted = f.uc.DeleteEventForm(ctx, f.eventID, form.ID) }()
		wg.Wait()
		if answered == nil {
			require.ErrorIs(t, deleted, participantModel.ErrEventFormHasAnswers.Err())
			answers, err := f.uc.ListEventFormAnswers(ctx, f.eventID, form.ID)
			require.NoError(t, err)
			require.Len(t, answers, 1)
			continue
		}
		require.NoError(t, deleted, "the answer was refused (%v), so the form went", answered)
	}
}
