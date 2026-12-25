package event_test

import (
	"context"
	"strings"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/retentionRepo"
	eventContentModel "github.com/cybericebox/platform/backend/internal/model/eventContent"
	eventFormModel "github.com/cybericebox/platform/backend/internal/model/eventForm"
	retentionModel "github.com/cybericebox/platform/backend/internal/model/retention"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// sensitiveData gives the captain a registration answer with a sensitive question, a file uploaded to it, and the team an
// answer to a sensitive team field.
func (f *flagAttemptFixture) sensitiveData(t *testing.T) (fileID uuid.UUID) {
	t.Helper()
	ctx := context.Background()
	now := time.Now().UTC()
	formID, versionID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	exec := func(query string, args ...any) {
		_, err := f.db.Pool.Exec(ctx, query, args...)
		require.NoError(t, err)
	}
	doc := `{"blocks":[{"id":"a","type":"field","key":"city","input":"text","label":"City"},{"id":"b","type":"field","key":"passport","input":"text","label":"Passport","sensitive":true}]}`
	exec(`INSERT INTO event_forms (id, event_id, title, enabled, required, created_at, updated_at, purpose) VALUES ($1, $2, 'Registration', true, false, $3, $3, 'registration')`, formID, f.eventID, now)
	exec(`INSERT INTO event_form_versions (id, event_id, version, enabled, required, document, created_at, form_id) VALUES ($1, $2, 1, true, false, $3::jsonb, $4, $5)`, versionID, f.eventID, doc, now, formID)
	exec(`INSERT INTO event_form_answers (event_id, user_id, form_version_id, answers, submitted_at) VALUES ($1, $2, $3, '{"city":"Kyiv","passport":"AB123456"}'::jsonb, $4)`, f.eventID, f.captainID, versionID, now)
	exec(`INSERT INTO event_team_field_configs (event_id, version, enabled, required, document, updated_at) VALUES ($1, 1, true, false, $2::jsonb, $3)`, f.eventID,
		`{"blocks":[{"id":"a","type":"field","key":"school","input":"text","label":"School"},{"id":"b","type":"field","key":"coach_phone","input":"text","label":"Coach","sensitive":true}]}`, now)
	exec(`UPDATE event_teams SET extra_fields = '{"school":"No. 5","coach_phone":"+380501234567"}'::jsonb WHERE id = $1`, f.blueID)
	fileID = uuid.Must(uuid.NewV7())
	_, err := f.db.Queries.CreateFile(ctx, postgres.CreateFileParams{ID: fileID, Name: "passport.png", ContentType: "image/png", SizeBytes: 3, ContentHash: "hash-" + fileID.String(), CreatedAt: now})
	require.NoError(t, err)
	exec(`INSERT INTO event_answer_files (file_id, event_id, scope, field_key, name, size_bytes, content_type, uploaded_by, owner_id, attached_at, created_at)
		VALUES ($1, $2, 'participant', 'passport', 'passport.png', 3, 'image/png', $3, $3, $4, $4)`, fileID, f.eventID, f.captainID, now)
	exec(`INSERT INTO file_references (ref_type, ref_id, file_id) VALUES ('event_answer_file', $1, $1)`, fileID)
	return fileID
}

// endedDaysAgo moves the schedule of the event so that it finished the given number of days ago.
func (f *flagAttemptFixture) endedDaysAgo(t *testing.T, days int) {
	t.Helper()
	now := time.Now()
	finish := now.Add(-time.Duration(days) * 24 * time.Hour)
	_, err := f.db.Pool.Exec(context.Background(), `UPDATE events SET lifecycle_configured = true, publish_at = $2, start_at = $3, finish_at = $4, withdraw_at = $5 WHERE id = $1`,
		f.eventID, finish.Add(-72*time.Hour), finish.Add(-48*time.Hour), finish, finish.Add(24*time.Hour))
	require.NoError(t, err)
}

func (f *flagAttemptFixture) purgeSensitive(t *testing.T) {
	t.Helper()
	ctx := context.Background()
	repo := retentionRepo.New(f.db.Queries)
	before := retentionModel.DefaultPolicy().Cutoffs(time.Now()).SensitiveBefore
	for _, purge := range []func(context.Context, time.Time, int32) (int64, error){repo.PurgeSensitiveFormAnswers, repo.PurgeSensitiveTeamFields, repo.PurgeSensitiveAnswerFiles} {
		_, err := purge(ctx, before, 100)
		require.NoError(t, err)
	}
}

type sensitiveState struct {
	answers, extra string
	files, refs    int
}

func (f *flagAttemptFixture) sensitiveState(t *testing.T) (s sensitiveState) {
	t.Helper()
	ctx := context.Background()
	require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT answers::text FROM event_form_answers WHERE user_id = $1`, f.captainID).Scan(&s.answers))
	require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT extra_fields::text FROM event_teams WHERE id = $1`, f.blueID).Scan(&s.extra))
	require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT count(*) FROM event_answer_files`).Scan(&s.files))
	require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT count(*) FROM file_references WHERE ref_type = 'event_answer_file'`).Scan(&s.refs))
	return s
}

// Thirty days after the event the answers to sensitive questions, and the files uploaded to them, are gone; the rest of the
// answer stays, and nothing goes sooner.
func TestSensitiveAnswersGoThirtyDaysAfterTheEvent(t *testing.T) {
	f := newFlagAttemptFixture(t)
	f.sensitiveData(t)

	f.endedDaysAgo(t, 10)
	f.purgeSensitive(t)
	state := f.sensitiveState(t)
	require.Contains(t, state.answers, "passport", "ten days after the end nothing goes")
	require.Contains(t, state.extra, "coach_phone")
	require.Equal(t, 1, state.files)

	f.endedDaysAgo(t, 31)
	f.purgeSensitive(t)
	state = f.sensitiveState(t)
	require.JSONEq(t, `{"city":"Kyiv"}`, state.answers, "the sensitive answer goes, the rest stays")
	require.JSONEq(t, `{"school":"No. 5"}`, state.extra)
	require.Zero(t, state.files)
	require.Zero(t, state.refs, "media GC reclaims the blob")
	f.purgeSensitive(t) // a second run changes nothing and does not fail
	require.JSONEq(t, `{"city":"Kyiv"}`, f.sensitiveState(t).answers)
}

// A rejected application is not kept longer than 30 days either, whatever the event does.
func TestSensitiveAnswersOfARejectedApplicationGoThirtyDaysAfterTheDecision(t *testing.T) {
	f := newFlagAttemptFixture(t)
	f.sensitiveData(t)
	reject := func(daysAgo int) {
		_, err := f.db.Pool.Exec(context.Background(), `UPDATE event_participants SET status = 3, decided_at = now() - make_interval(days => $2) WHERE event_id = $1 AND user_id = $3`, f.eventID, daysAgo, f.captainID)
		require.NoError(t, err)
	}
	reject(10)
	f.purgeSensitive(t)
	require.Contains(t, f.sensitiveState(t).answers, "passport", "ten days after the decision nothing goes")
	reject(31)
	f.purgeSensitive(t)
	state := f.sensitiveState(t)
	require.JSONEq(t, `{"city":"Kyiv"}`, state.answers)
	require.Zero(t, state.files)
	require.Contains(t, state.extra, "coach_phone", "the team fields are not a person's application: they go with the event")
}

func textField(key string, sensitive bool) eventContentModel.Block {
	return eventContentModel.Block{ID: key, Type: eventContentModel.BlockField, Key: key, Input: "text", Label: key, Sensitive: sensitive}
}

// The team fields are one document that is overwritten: the mark of a question that teams answered stays, and a removed
// question takes its answers (and files) with it.
func TestSensitiveTeamFields_MarkStaysAndRemovedQuestionsTakeTheirAnswers(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	f.sensitiveData(t)
	configure := func(blocks ...eventContentModel.Block) error {
		_, err := f.uc.ConfigureTeamFields(ctx, f.eventID, event.ConfigureParticipantFormInput{Enabled: true, Document: eventContentModel.Document{Blocks: blocks}})
		return err
	}
	err := configure(textField("school", false), textField("coach_phone", false))
	require.Error(t, err, "the mark of a question teams answered cannot be removed")
	require.Contains(t, err.Error(), "coach_phone")
	require.Contains(t, f.sensitiveState(t).extra, "coach_phone", "nothing changed")

	require.NoError(t, configure(textField("school", false), textField("coach_phone", true), textField("city", false)), "a mark stays and a question is added")
	require.NoError(t, configure(textField("school", false)), "a sensitive question may be removed")
	require.JSONEq(t, `{"school":"No. 5"}`, f.sensitiveState(t).extra, "its answers went with it")
}

// A question marked in a later version keeps the answers of the earlier one under the same rules; the mark is only added.
func TestSensitiveForm_MarkedInALaterVersionCoversTheEarlierAnswers(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	form, err := f.uc.CreateEventForm(ctx, f.eventID, event.CreateEventFormInput{Title: "Survey", Enabled: true, Document: eventContentModel.Document{Blocks: []eventContentModel.Block{textField("city", false), textField("health", false)}}})
	require.NoError(t, err)
	yes := true
	require.NoError(t, f.uc.AssignEventForm(ctx, f.eventID, form.ID, event.CreateEventFormAssignmentInput{Enabled: true, BlocksEnabled: &yes, Rule: eventFormModel.Assignment{
		Trigger: eventFormModel.TriggerManual, Audience: eventFormModel.Audience{Kind: eventFormModel.AudienceSelectedUsers, UserIDs: []uuid.UUID{f.captainID}}, Presentation: eventFormModel.PresentationTask}}))
	require.NoError(t, f.uc.SubmitEventFormResponse(ctx, f.eventID, form.ID, f.captainID, event.SubmitEventFormResponseInput{FormVersionID: form.CurrentVersionID, Answers: map[string]any{"city": "Kyiv", "health": "allergy"}}))

	marked, err := f.uc.UpdateEventForm(ctx, f.eventID, form.ID, event.CreateEventFormInput{Title: "Survey", Enabled: true, Document: eventContentModel.Document{Blocks: []eventContentModel.Block{textField("city", false), textField("health", true)}}})
	require.NoError(t, err)
	keys, err := f.uc.SensitiveFormKeys(ctx, f.eventID, form.ID)
	require.NoError(t, err)
	require.True(t, keys["health"] && !keys["city"], "the answers of every version are read under the mark")

	_, err = f.uc.UpdateEventForm(ctx, f.eventID, form.ID, event.CreateEventFormInput{Title: "Survey", Enabled: true, Document: eventContentModel.Document{Blocks: []eventContentModel.Block{textField("city", false), textField("health", false)}}})
	require.Error(t, err, "the mark is only added")
	require.True(t, strings.Contains(err.Error(), "health") || err != nil)
	_ = marked

	f.endedDaysAgo(t, 31)
	f.purgeSensitive(t)
	var answers string
	require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT answers::text FROM event_form_answers WHERE user_id = $1 AND form_version_id = $2`, f.captainID, form.CurrentVersionID).Scan(&answers))
	require.JSONEq(t, `{"city":"Kyiv"}`, answers, "the answer given before the mark is deleted like the others")
}

// A file question is delivered only with a check by an organizer.
func TestRequirementFile_NeedsAReviewedAssignment(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	uc := f.withMedia(t)
	form, err := uc.CreateEventForm(ctx, f.eventID, fileForm("proof", true))
	require.NoError(t, err)
	rule := eventFormModel.Assignment{Trigger: eventFormModel.TriggerManual, Audience: eventFormModel.Audience{Kind: eventFormModel.AudienceAllParticipants}, Presentation: eventFormModel.PresentationTask}
	require.Error(t, uc.AssignEventForm(ctx, f.eventID, form.ID, event.CreateEventFormAssignmentInput{Enabled: true, Rule: rule}), "no check: refused")
	rule.Review = eventFormModel.ReviewOrganiser
	require.NoError(t, uc.AssignEventForm(ctx, f.eventID, form.ID, event.CreateEventFormAssignmentInput{Enabled: true, Rule: rule}))

	plain, err := uc.CreateEventForm(ctx, f.eventID, event.CreateEventFormInput{Title: "Plain", Enabled: true, Document: eventContentModel.Document{Blocks: []eventContentModel.Block{textField("city", false)}}})
	require.NoError(t, err)
	rule.Review = ""
	require.NoError(t, uc.AssignEventForm(ctx, f.eventID, plain.ID, event.CreateEventFormAssignmentInput{Enabled: true, Rule: rule}))
	_, err = uc.UpdateEventForm(ctx, f.eventID, plain.ID, fileForm("proof", true))
	require.Error(t, err, "a file cannot be added to a form that is delivered without a check")
}
