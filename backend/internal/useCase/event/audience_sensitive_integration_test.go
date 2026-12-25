package event_test

import (
	"context"
	"testing"

	"github.com/stretchr/testify/require"

	eventContentModel "github.com/cybericebox/platform/backend/internal/model/eventContent"
	eventFormModel "github.com/cybericebox/platform/backend/internal/model/eventForm"
	participantModel "github.com/cybericebox/platform/backend/internal/model/participant"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

func byAnswerRule(key string) event.CreateEventFormAssignmentInput {
	return event.CreateEventFormAssignmentInput{Enabled: true, Rule: eventFormModel.Assignment{Trigger: eventFormModel.TriggerManual, Presentation: eventFormModel.PresentationTask,
		Audience: eventFormModel.Audience{Kind: eventFormModel.AudienceByAnswer, Answer: &eventFormModel.AnswerCondition{Key: key, Op: eventFormModel.ConditionPresent}}}}
}

// Who got a form tells the answer: a rule cannot pick people by a sensitive question.
func TestAudienceByAnswer_NotBySensitiveQuestion(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	f.sensitiveData(t)
	form, err := f.uc.CreateEventForm(ctx, f.eventID, proofForm())
	require.NoError(t, err)
	err = f.uc.AssignEventForm(ctx, f.eventID, form.ID, byAnswerRule("passport"))
	require.ErrorIs(t, err, participantModel.ErrParticipantFormInvalid.Err())
	require.Contains(t, err.Error(), "passport")
	require.NoError(t, f.uc.AssignEventForm(ctx, f.eventID, form.ID, byAnswerRule("city")), "an ordinary question is fine")
}

// A question cannot become sensitive while a rule picks people by it; the error names the form of the rule.
func TestAudienceByAnswer_QuestionUsedByARuleCannotBecomeSensitive(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	f.sensitiveData(t)
	form, err := f.uc.CreateEventForm(ctx, f.eventID, proofForm())
	require.NoError(t, err)
	require.NoError(t, f.uc.AssignEventForm(ctx, f.eventID, form.ID, byAnswerRule("city")))

	document := eventContentModel.Document{Blocks: []eventContentModel.Block{
		{ID: "a", Type: eventContentModel.BlockField, Key: "city", Input: "text", Label: "City", Sensitive: true},
		{ID: "b", Type: eventContentModel.BlockField, Key: "passport", Input: "text", Label: "Passport", Sensitive: true}}}
	_, err = f.uc.ConfigureParticipantForm(ctx, f.eventID, event.ConfigureParticipantFormInput{Enabled: true, Document: document})
	require.ErrorIs(t, err, participantModel.ErrParticipantFormInvalid.Err())
	require.Contains(t, err.Error(), "Team proof")
	require.Contains(t, err.Error(), "city")
}
