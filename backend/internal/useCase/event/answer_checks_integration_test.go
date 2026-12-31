package event_test

import (
	"context"
	"errors"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	eventContentModel "github.com/cybericebox/platform/backend/internal/model/eventContent"
	eventTeamModel "github.com/cybericebox/platform/backend/internal/model/eventTeam"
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

// A new team takes the file an organiser uploaded for it: the file belongs to the team from then on. One file cannot answer
// for two teams.
func TestTeamBatch_TakesTheFileOfANewTeam(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	_, err := f.uc.ConfigureTeamFields(ctx, f.eventID, event.ConfigureParticipantFormInput{Enabled: true, Required: true, Document: eventContentModel.Document{Blocks: []eventContentModel.Block{
		{ID: "d", Type: eventContentModel.BlockField, Key: "doc", Input: "file", Label: "Document", Required: true, FileTypes: []string{"pdf"}, MaxSizeMB: 1}}}})
	require.NoError(t, err)
	_, err = f.db.Pool.Exec(ctx, `UPDATE event_configs SET min_team_size = 1 WHERE event_id = $1`, f.eventID)
	require.NoError(t, err)
	file := uuid.Must(uuid.NewV7())
	_, err = f.db.Pool.Exec(ctx, `INSERT INTO file_blobs (content_hash, size_bytes, ref_count, created_at) VALUES ('team-batch', 4, 1, now())`)
	require.NoError(t, err)
	_, err = f.db.Pool.Exec(ctx, `INSERT INTO files (id, name, content_type, size_bytes, content_hash, created_at) VALUES ($1, 'rules.pdf', 'application/pdf', 4, 'team-batch', now())`, file)
	require.NoError(t, err)
	_, err = f.db.Pool.Exec(ctx, `INSERT INTO event_answer_files (file_id, event_id, scope, field_key, name, size_bytes, content_type, uploaded_by, created_at)
		VALUES ($1, $2, 'team', 'doc', 'rules.pdf', 4, 'application/pdf', $3, now())`, file, f.eventID, f.ownerID)
	require.NoError(t, err)
	team := func(name, email string) event.BatchTeamInput {
		return event.BatchTeamInput{Name: name, CaptainEmail: email, Members: []event.BatchTeamMemberInput{{Email: email}}, Fields: map[string]any{"doc": map[string]any{"id": file.String()}}}
	}

	_, err = f.uc.CreateManagedTeams(ctx, f.eventID, f.ownerID, []event.BatchTeamInput{team("First", "first@example.com"), team("Second", "second@example.com")}, false, true)
	require.ErrorIs(t, err, eventTeamModel.ErrEventTeamFieldsInvalid.Err())

	result, err := f.uc.CreateManagedTeams(ctx, f.eventID, f.ownerID, []event.BatchTeamInput{team("First", "first@example.com")}, false, true)
	require.NoError(t, err)
	require.Empty(t, result.Issues)
	require.Len(t, result.Teams, 1)
	var owner uuid.UUID
	require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT owner_id FROM event_answer_files WHERE file_id = $1 AND attached_at IS NOT NULL`, file).Scan(&owner))
	require.Equal(t, result.Teams[0].ID, owner)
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
