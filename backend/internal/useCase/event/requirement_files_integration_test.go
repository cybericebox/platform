package event_test

import (
	"context"
	"io"
	"strings"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventContentModel "github.com/cybericebox/platform/backend/internal/model/eventContent"
	eventFormModel "github.com/cybericebox/platform/backend/internal/model/eventForm"
	mediaModel "github.com/cybericebox/platform/backend/internal/model/media"
	participantModel "github.com/cybericebox/platform/backend/internal/model/participant"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// dbMedia stores an upload as a row of files, as the media store does, without a blob store.
type dbMedia struct {
	brandMediaFake
	queries *postgres.Queries
}

func (m *dbMedia) UploadFile(ctx context.Context, name, contentType string, r io.Reader, by uuid.UUID) (mediaModel.File, error) {
	data, err := io.ReadAll(r)
	if err != nil {
		return mediaModel.File{}, err
	}
	id := uuid.Must(uuid.NewV7())
	if _, err = m.queries.CreateFile(ctx, postgres.CreateFileParams{ID: id, Name: name, ContentType: contentType, SizeBytes: int64(len(data)), ContentHash: "hash-" + id.String(), CreatedAt: time.Now()}); err != nil {
		return mediaModel.File{}, err
	}
	return mediaModel.File{ID: id, Name: name, ContentType: contentType, SizeBytes: int64(len(data))}, nil
}

const pdfBody = "%PDF-1.7\n"

func fileForm(key string, sensitive bool) event.CreateEventFormInput {
	return event.CreateEventFormInput{Title: "Proof of age", Enabled: true, Required: true, Document: eventContentModel.Document{Blocks: []eventContentModel.Block{
		{ID: "f", Type: eventContentModel.BlockField, Key: key, Input: "file", Label: "Document", Required: true, FileTypes: []string{"pdf"}, Sensitive: sensitive}}}}
}

// withMedia is the use case of the fixture with a media store behind it.
func (f *flagAttemptFixture) withMedia(t *testing.T) *event.EventUseCase {
	t.Helper()
	return event.NewEventUseCase(event.Dependencies{
		Repo: f.db.Queries, UoW: postgres.NewUnitOfWorker[event.IRepository](postgres.NewUoWFactory(f.db.Pool)),
		SignalPublishers: event.NewOutboxSignalPublisherFactory(time.Now), BrandMedia: &dbMedia{queries: f.db.Queries},
	})
}

func (f *flagAttemptFixture) deliverTo(t *testing.T, uc *event.EventUseCase, in event.CreateEventFormInput) (formID, versionID uuid.UUID) {
	t.Helper()
	form, err := uc.CreateEventForm(context.Background(), f.eventID, in)
	require.NoError(t, err)
	yes := true
	require.NoError(t, uc.AssignEventForm(context.Background(), f.eventID, form.ID, event.CreateEventFormAssignmentInput{Enabled: true, BlocksEnabled: &yes, Rule: eventFormModel.Assignment{
		Trigger: eventFormModel.TriggerManual, Audience: eventFormModel.Audience{Kind: eventFormModel.AudienceSelectedUsers, UserIDs: []uuid.UUID{f.captainID}},
		Presentation: eventFormModel.PresentationTask, Gates: []eventFormModel.Capability{eventFormModel.CapabilityChallengeSubmit}, Review: eventFormModel.ReviewOrganiser}}))
	return form.ID, form.CurrentVersionID
}

// A form asks a file only as a sensitive question: a document with no deletion date is never collected.
func TestRequirementFile_OnlyASensitiveQuestion(t *testing.T) {
	f := newFlagAttemptFixture(t)
	uc := f.withMedia(t)
	_, err := uc.CreateEventForm(context.Background(), f.eventID, fileForm("proof", false))
	require.ErrorIs(t, err, participantModel.ErrParticipantFormInvalid.WithMessage("").Err(), "not sensitive: refused")
	_, err = uc.CreateEventForm(context.Background(), f.eventID, fileForm("proof", true))
	require.NoError(t, err)
}

// The person uploads the file, answers with it, an organizer checks; staff without the personal-data key do not get the file,
// and 30 days after the event it is gone.
func TestRequirementFile_UploadAnswerCheckAndDelete(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	uc := f.withMedia(t)
	formID, versionID := f.deliverTo(t, uc, fileForm("proof", true))

	_, err := uc.UploadOwnFormAnswerFile(ctx, f.eventID, formID, f.ownerID, "proof", "id.pdf", strings.NewReader(pdfBody))
	require.ErrorIs(t, err, participantModel.ErrEventFormNotFoundForAnswer.Err(), "only the person the form is delivered to uploads")
	_, err = uc.UploadOwnFormAnswerFile(ctx, f.eventID, formID, f.captainID, "nope", "id.pdf", strings.NewReader(pdfBody))
	require.ErrorIs(t, err, eventModel.ErrAnswerFileFieldInvalid.Err(), "a question that does not ask a file")
	file, err := uc.UploadOwnFormAnswerFile(ctx, f.eventID, formID, f.captainID, "proof", "id.pdf", strings.NewReader(pdfBody))
	require.NoError(t, err)

	other, _ := f.deliverTo(t, uc, fileForm("proof", true))
	require.ErrorIs(t, uc.SubmitEventFormResponse(ctx, f.eventID, other, f.captainID, event.SubmitEventFormResponseInput{FormVersionID: otherVersion(t, uc, f, other),
		Answers: map[string]any{"proof": map[string]any{"id": file.ID.String()}}}), eventModel.ErrAnswerFileUnavailable.Err(), "a file of another form is not this answer")

	require.NoError(t, uc.SubmitEventFormResponse(ctx, f.eventID, formID, f.captainID, event.SubmitEventFormResponseInput{FormVersionID: versionID,
		Answers: map[string]any{"proof": map[string]any{"id": file.ID.String()}}}))
	require.Equal(t, eventFormModel.StateSubmitted, f.deliveryOf(t, formID).State)
	own, _, err := uc.StreamOwnAnswerFile(ctx, f.eventID, f.captainID, file.ID)
	require.NoError(t, err, "the person reads their own file")
	_ = own.Close()
	_, _, err = uc.StreamOwnAnswerFile(ctx, f.eventID, f.ownerID, file.ID)
	require.ErrorIs(t, err, eventModel.ErrAnswerFileNotFound.Err(), "nobody else")

	_, _, err = uc.StreamManagedAnswerFile(ctx, f.eventID, file.ID, false)
	require.ErrorIs(t, err, eventModel.ErrAnswerFileNotFound.Err(), "staff without the personal-data key do not get a sensitive file")
	staff, _, err := uc.StreamManagedAnswerFile(ctx, f.eventID, file.ID, true)
	require.NoError(t, err)
	_ = staff.Close()

	_, err = uc.UploadOwnFormAnswerFile(ctx, f.eventID, formID, f.captainID, "proof", "id.pdf", strings.NewReader(pdfBody))
	require.ErrorIs(t, err, participantModel.ErrEventFormAnswerLocked.Err(), "no new upload while the answer waits for a check")

	f.endedDaysAgo(t, 31)
	f.purgeSensitive(t)
	var files int
	require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT count(*) FROM event_answer_files WHERE scope = 'form'`).Scan(&files))
	require.Zero(t, files, "30 days after the event the file is gone")
}

func otherVersion(t *testing.T, uc *event.EventUseCase, f *flagAttemptFixture, formID uuid.UUID) uuid.UUID {
	t.Helper()
	form, err := uc.GetEventForm(context.Background(), f.eventID, formID)
	require.NoError(t, err)
	return form.CurrentVersionID
}

// A returned answer sent again with another file leaves the old file unreachable: it is released at once.
func TestRequirementFile_ReplacingAFileReleasesTheOldOne(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	uc := f.withMedia(t)
	formID, versionID := f.deliverTo(t, uc, fileForm("proof", true))
	upload := func() event.AnswerFileView {
		file, err := uc.UploadOwnFormAnswerFile(ctx, f.eventID, formID, f.captainID, "proof", "id.pdf", strings.NewReader(pdfBody))
		require.NoError(t, err)
		return file
	}
	answer := func(file event.AnswerFileView) {
		require.NoError(t, uc.SubmitEventFormResponse(ctx, f.eventID, formID, f.captainID, event.SubmitEventFormResponseInput{FormVersionID: versionID, Answers: map[string]any{"proof": map[string]any{"id": file.ID.String()}}}))
	}
	first := upload()
	answer(first)
	_, err := uc.ReviewEventFormDelivery(ctx, f.eventID, formID, f.captainID, event.ReviewReturn, "unreadable", f.ownerID)
	require.NoError(t, err)
	second := upload()
	answer(second)
	_, _, err = uc.StreamOwnAnswerFile(ctx, f.eventID, f.captainID, first.ID)
	require.ErrorIs(t, err, eventModel.ErrAnswerFileNotFound.Err(), "the old file is gone")
	var refs int
	require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT count(*) FROM file_references WHERE ref_type = 'event_answer_file' AND file_id = $1`, first.ID).Scan(&refs))
	require.Zero(t, refs, "and so is its reference: media GC reclaims the blob")
}
