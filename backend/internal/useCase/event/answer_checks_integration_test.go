package event_test

import (
	"context"
	"errors"
	"testing"

	"github.com/stretchr/testify/require"

	eventContentModel "github.com/cybericebox/platform/backend/internal/model/eventContent"
	participantModel "github.com/cybericebox/platform/backend/internal/model/participant"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
	libError "github.com/cybericebox/platform/backend/pkg/err"
)

func refusedField(t *testing.T, failure error) any {
	t.Helper()
	var coded libError.Error
	require.True(t, errors.As(failure, &coded), "an application error: %v", failure)
	return coded.PublicContext()[participantModel.DetailField]
}

func phoneQuestions(check *eventContentModel.AnswerCheck) eventContentModel.Document {
	return eventContentModel.Document{Blocks: []eventContentModel.Block{
		{ID: "a", Type: eventContentModel.BlockField, Key: "adult", Input: "checkbox", Label: "Adult", Editable: true},
		{ID: "c", Type: eventContentModel.BlockField, Key: "city", Input: "text", Label: "City", Required: true},
		{ID: "p", Type: eventContentModel.BlockField, Key: "phone", Input: "text", Label: "Phone", Editable: true, Check: check,
			Condition: &eventContentModel.Condition{FieldKey: "adult", Operator: "equals", Value: true}},
	}}
}

// The check is held on the way in: a required question and a failed check name their question, a hidden question is not
// looked at, and an answer stored before the check appeared stays until it is edited.
func TestAnswerChecks_RegistrationForm(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	configure := func(check *eventContentModel.AnswerCheck) {
		_, err := f.uc.ConfigureParticipantForm(ctx, f.eventID, event.ConfigureParticipantFormInput{Enabled: true, Required: true, Document: phoneQuestions(check)})
		require.NoError(t, err)
	}
	submit := func(answers map[string]any) error {
		_, err := f.uc.SubmitParticipantForm(ctx, f.eventID, f.captainID, event.SubmitParticipantFormInput{Answers: answers})
		return err
	}

	configure(nil)
	err := submit(map[string]any{"adult": true, "phone": "old"})
	require.ErrorIs(t, err, participantModel.ErrParticipantFieldRequired.Err())
	require.Equal(t, "city", refusedField(t, err))
	require.NoError(t, submit(map[string]any{"adult": true, "city": "Kyiv", "phone": "old"}))

	configure(&eventContentModel.AnswerCheck{Type: "text", Op: "phone"})
	require.NoError(t, submit(map[string]any{"adult": true, "city": "Kyiv", "phone": "old"}), "stored before the check")
	err = submit(map[string]any{"adult": true, "city": "Kyiv", "phone": "new"})
	require.ErrorIs(t, err, participantModel.ErrParticipantAnswerCheck.Err())
	require.Equal(t, "phone", refusedField(t, err))
	require.NoError(t, submit(map[string]any{"adult": false, "city": "Kyiv", "phone": "new"}), "a hidden question is not checked")
}

// A batch of teams reports the question of a team answer that does not pass, and writes nothing.
func TestAnswerChecks_TeamBatchNamesTheQuestion(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	_, err := f.uc.ConfigureTeamFields(ctx, f.eventID, event.ConfigureParticipantFormInput{Enabled: true, Document: eventContentModel.Document{Blocks: []eventContentModel.Block{
		{ID: "n", Type: eventContentModel.BlockField, Key: "school", Input: "text", Label: "School", Check: &eventContentModel.AnswerCheck{Type: "length", Op: "min", Min: ptr(3.0)}}}}})
	require.NoError(t, err)
	result, err := f.uc.CreateManagedTeams(ctx, f.eventID, f.ownerID, []event.BatchTeamInput{{Name: "Checked team", CaptainEmail: "checked@example.com", Partial: true,
		Members: []event.BatchTeamMemberInput{{Email: "checked@example.com"}}, Fields: map[string]any{"school": "ab"}}}, true, true)
	require.NoError(t, err)
	var fields []string
	for _, issue := range result.Issues {
		if issue.Code == event.BatchIssueTeamFields {
			fields = append(fields, issue.Field)
		}
	}
	require.Equal(t, []string{"school"}, fields)
}
