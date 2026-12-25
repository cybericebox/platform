package event_test

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/retentionRepo"
	fairPlayCaseModel "github.com/cybericebox/platform/backend/internal/model/fairPlayCase"
	retentionModel "github.com/cybericebox/platform/backend/internal/model/retention"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// eraseFairPlay runs every erasure step of fair play as the daily job does at the moment at.
func (f *fairPlayFixture) eraseFairPlay(t *testing.T, at time.Time) {
	t.Helper()
	ctx := context.Background()
	// The worker has delivered what was queued.
	f.exec(t, "UPDATE signal_outbox SET status = 'completed' WHERE status = 'pending'")
	repo := retentionRepo.New(f.db.Queries)
	cut := retentionModel.DefaultPolicy().Cutoffs(at)
	_, err := repo.EraseFairPlayCaseTexts(ctx, cut, at, 100)
	require.NoError(t, err)
	_, err = repo.EraseFairPlayReportTexts(ctx, cut, 100)
	require.NoError(t, err)
	_, err = repo.EraseDeletedAuthorsReportBodies(ctx, 100)
	require.NoError(t, err)
	_, err = repo.DeleteOldFairPlayNotifications(ctx, cut, 100)
	require.NoError(t, err)
	_, err = repo.EraseFairPlaySignalMessages(ctx, cut, 100)
	require.NoError(t, err)
	_, err = repo.EraseSolveReviewNotes(ctx, cut, 100)
	require.NoError(t, err)
}

func (f *fairPlayFixture) exec(t *testing.T, sql string, args ...any) {
	t.Helper()
	_, err := f.db.Pool.Exec(context.Background(), sql, args...)
	require.NoError(t, err)
}

func (f *fairPlayFixture) finishedAt(t *testing.T, at time.Time) {
	f.exec(t, `UPDATE events SET lifecycle_configured = true, manual_finished_at = NULL, publish_at = $2::timestamptz - interval '3 days',
		start_at = $2::timestamptz - interval '2 days', finish_at = $2, withdraw_at = $2::timestamptz + interval '1 year' WHERE id = $1`, f.eventID, at)
}

// secrets counts the rows of every place that keeps a text of fair play and still holds one of the marked texts.
func (f *fairPlayFixture) secrets(t *testing.T) map[string]int {
	t.Helper()
	out := map[string]int{}
	for table, row := range map[string]string{
		"fair_play_cases": "x", "fair_play_case_decisions": "x", "fair_play_case_facts": "x", "fair_play_reports": "x",
		"event_journal": "x", "solve_integrity_reviews": "x", "challenge_attempt_decisions": "x", "in_app_notifications": "x", "signal_outbox": "x", "signal_hook_executions": "x",
	} {
		var n int
		require.NoError(t, f.db.Pool.QueryRow(context.Background(), "SELECT count(*) FROM "+table+" "+row+" WHERE to_jsonb(x)::text LIKE '%SECRET%'").Scan(&n))
		if n > 0 {
			out[table] = n
		}
	}
	return out
}

// decidedWithAppeal is a foreign flag case decided by annulling the answer, with an answered appeal and the queued copies.
func decidedWithAppeal(t *testing.T) (*fairPlayFixture, uuid.UUID) {
	t.Helper()
	f := newFairPlayFixture(t)
	ctx := context.Background()
	f.send(t, f.captainID, f.staticChallenge, "ICE{wrong}")
	f.exec(t, "UPDATE team_challenges SET expected_flag = 'ICE{blue-own-flag-0009}' WHERE event_team_id = $1 AND event_challenge_id = $2", f.blueID, f.staticChallenge)
	f.send(t, f.captainID, f.staticChallenge, "ICE{blue-own-flag-0009}")
	f.send(t, f.redCaptain, f.staticChallenge, "ICE{blue-own-flag-0009}")
	f.exec(t, "UPDATE exercise_versions SET variants = jsonb_set(variants, '{0,tasks,0,check,answer,values}', '[]'::jsonb)")
	f.scan(t)
	items := f.cases(t, event.FairPlayCaseFilter{})
	require.Len(t, items, 1)
	_, err := f.uc.DecideFairPlayCase(ctx, f.eventID, items[0].ID, event.DecideFairPlayCaseInput{Outcome: fairPlayCaseModel.OutcomeAnswerAnnulled,
		Reason: "SECRET reason", TeamID: f.blueID, ChallengeID: f.staticChallenge}, f.ownerID)
	require.NoError(t, err)
	// The facts hold ids; a text a rule copies into them is what goes.
	f.exec(t, `UPDATE fair_play_case_facts SET payload = payload || '{"value": "SECRET value"}'`)
	report, err := f.uc.SendFairPlayReport(ctx, f.eventID, f.redCaptain, event.SendFairPlayReportInput{Kind: fairPlayCaseModel.ReportAppeal, Body: "SECRET body"})
	require.NoError(t, err)
	for _, table := range []string{"in_app_notifications", "signal_outbox"} {
		if table == "signal_outbox" {
			f.exec(t, `INSERT INTO signal_outbox (id, signal_type, occurred_at, payload, status, available_at, created_at)
				VALUES ($1, 'participant.fair_play.answer', now(), jsonb_build_object('scope_event_id', $2::text, 'message', 'SECRET message'), 'completed', now(), now())`,
				uuid.Must(uuid.NewV7()), f.eventID.String())
			continue
		}
		f.exec(t, `INSERT INTO in_app_notifications (id, user_id, title, body, surface, notification_type, scope_event_id)
			VALUES ($1, $2, 't', 'SECRET answer', 'inbox', 'participant.fair_play.answer', $3)`, uuid.Must(uuid.NewV7()), f.redCaptain, f.eventID)
	}
	return f, report.ID
}

func TestFairPlayTextsGoThirtyDaysAfterTheEvent(t *testing.T) {
	f, reportID := decidedWithAppeal(t)
	ctx := context.Background()
	now := time.Now().UTC()
	f.finishedAt(t, now.Add(-time.Hour))
	caseID := f.cases(t, event.FairPlayCaseFilter{})[0].ID

	// An appeal that still waits for its answer keeps the report, the case and the messages.
	f.eraseFairPlay(t, now.AddDate(0, 0, 31))
	before := f.secrets(t)
	for _, table := range []string{"fair_play_cases", "fair_play_reports", "event_journal", "challenge_attempt_decisions", "in_app_notifications"} {
		require.NotZero(t, before[table], table)
	}

	// Answered by the owner: there is no other juror in the fixture.
	_, err := f.uc.AnswerFairPlayReport(ctx, f.eventID, reportID, "SECRET answer", f.ownerID, true, true)
	require.NoError(t, err)
	// Not due yet.
	f.eraseFairPlay(t, now.AddDate(0, 0, 29))
	require.NotZero(t, f.secrets(t)["fair_play_reports"])

	f.eraseFairPlay(t, now.AddDate(0, 0, 31))
	require.Empty(t, f.secrets(t))

	// Who, the outcome and the links stay; the page reads the erased case.
	detail, err := f.uc.GetFairPlayCase(ctx, f.eventID, caseID)
	require.NoError(t, err)
	require.True(t, detail.TextsErased)
	require.Empty(t, detail.Reason)
	require.Empty(t, detail.TeamMessage)
	require.NotNil(t, detail.Outcome)
	require.NotEqual(t, uuid.Nil, detail.DecidedBy)
	require.NotEmpty(t, detail.Teams)
	require.NotEmpty(t, detail.Facts)
	report, err := f.uc.GetFairPlayReport(ctx, f.eventID, reportID)
	require.NoError(t, err)
	require.Empty(t, report.Body+report.Answer)
	require.Equal(t, "answered", report.Status)
	require.NotNil(t, report.CaseID)
	raw, err := json.Marshal(detail)
	require.NoError(t, err)
	require.False(t, strings.Contains(string(raw), "SECRET"))

	// A new scan of the finished event opens no new case for facts that were already decided.
	f.scan(t)
	require.Len(t, f.cases(t, event.FairPlayCaseFilter{}), 1)
}

func TestFairPlayALateDecisionStaysSevenDays(t *testing.T) {
	f, reportID := decidedWithAppeal(t)
	ctx := context.Background()
	_, err := f.uc.AnswerFairPlayReport(ctx, f.eventID, reportID, "SECRET answer", f.ownerID, true, true)
	require.NoError(t, err)
	now := time.Now().UTC()
	// The event ended 40 days ago: everything here was decided after its texts were due.
	f.finishedAt(t, now.AddDate(0, 0, -40))

	f.eraseFairPlay(t, now.AddDate(0, 0, 6))
	require.NotZero(t, f.secrets(t)["fair_play_cases"])
	require.NotZero(t, f.secrets(t)["fair_play_reports"])
	f.eraseFairPlay(t, now.AddDate(0, 0, 8))
	require.Empty(t, f.secrets(t))
}

func TestFairPlayReportOfADeletedAccountLosesItsBodyOnceClosed(t *testing.T) {
	f, reportID := decidedWithAppeal(t)
	ctx := context.Background()
	f.finishedAt(t, time.Now().UTC().Add(time.Hour))
	f.exec(t, "UPDATE users SET deleted_at = now() WHERE id = $1", f.redCaptain)
	body := func() string {
		var v string
		require.NoError(t, f.db.Pool.QueryRow(ctx, "SELECT body FROM fair_play_reports WHERE id = $1", reportID).Scan(&v))
		return v
	}
	f.eraseFairPlay(t, time.Now())
	require.NotEmpty(t, body(), "an unanswered appeal is not touched")

	f.exec(t, "UPDATE fair_play_reports SET status = 'answered', answer = 'SECRET answer', answered_at = now() WHERE id = $1", reportID)
	f.eraseFairPlay(t, time.Now())
	require.Empty(t, body())
}

// A permanent event has no end to count from: the texts go thirty days after the decision or the answer.
func TestFairPlayTextsOfAPermanentEventGoThirtyDaysAfterTheDecision(t *testing.T) {
	f, reportID := decidedWithAppeal(t)
	ctx := context.Background()
	now := time.Now().UTC()
	f.exec(t, `UPDATE events SET lifecycle_configured = true, manual_finished_at = NULL, publish_at = $2::timestamptz - interval '3 days',
		start_at = $2::timestamptz - interval '2 days', finish_at = NULL, withdraw_at = NULL, archive_at = NULL WHERE id = $1`, f.eventID, now.Add(-time.Hour))

	// An unanswered appeal still keeps the report, its case and the messages.
	f.eraseFairPlay(t, now.AddDate(0, 0, 31))
	for _, table := range []string{"fair_play_cases", "fair_play_reports", "event_journal", "in_app_notifications"} {
		require.NotZero(t, f.secrets(t)[table], table)
	}

	_, err := f.uc.AnswerFairPlayReport(ctx, f.eventID, reportID, "SECRET answer", f.ownerID, true, true)
	require.NoError(t, err)
	f.eraseFairPlay(t, now.AddDate(0, 0, 29))
	require.NotZero(t, f.secrets(t)["fair_play_cases"])
	require.NotZero(t, f.secrets(t)["fair_play_reports"])
	f.eraseFairPlay(t, now.AddDate(0, 0, 31))
	require.Empty(t, f.secrets(t))
}

// The organiser's note on a reviewed solve is the text of a fair play decision: it goes on the same terms, the review stays.
func TestSolveReviewNoteGoesWithTheFairPlayTexts(t *testing.T) {
	now := time.Now().UTC()
	for name, c := range map[string]struct {
		finish     *time.Time
		kept, gone int // days after the review
	}{
		"an event that ends":  {finish: ptr(now.Add(time.Hour)), kept: 29, gone: 31},
		"a review given late": {finish: ptr(now.AddDate(0, 0, -40)), kept: 6, gone: 8},
		"a permanent event":   {kept: 29, gone: 31},
	} {
		t.Run(name, func(t *testing.T) {
			f := newFairPlayFixture(t)
			f.send(t, f.captainID, f.staticChallenge, "ICE{wrong}")
			f.exec(t, `UPDATE events SET lifecycle_configured = true, manual_finished_at = NULL, publish_at = $2::timestamptz - interval '3 days',
				start_at = $2::timestamptz - interval '2 days', finish_at = $3, withdraw_at = NULL, archive_at = NULL WHERE id = $1`,
				f.eventID, now.AddDate(0, 0, -41), c.finish)
			f.exec(t, `INSERT INTO solve_integrity_reviews (team_challenge_id, event_id, note, reviewed_by, reviewed_at)
				SELECT id, event_id, 'SECRET note', $2, $3 FROM team_challenges WHERE event_team_id = $1 LIMIT 1`, f.blueID, f.ownerID, now)

			f.eraseFairPlay(t, now.AddDate(0, 0, c.kept))
			require.Equal(t, 1, f.secrets(t)["solve_integrity_reviews"])
			f.eraseFairPlay(t, now.AddDate(0, 0, c.gone))
			require.Empty(t, f.secrets(t)["solve_integrity_reviews"])
			require.Equal(t, 1, f.count(t, "SELECT count(*) FROM solve_integrity_reviews WHERE reviewed_by = $1 AND note = ''", f.ownerID), "the review stays")
		})
	}
}
