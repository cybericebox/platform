package event_test

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/backend/internal/delivery/repository/postgres"
	"github.com/cybericebox/backend/internal/delivery/repository/retentionRepo"
	retentionModel "github.com/cybericebox/backend/internal/model/retention"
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
