package event_test

import (
	"context"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventConfigModel "github.com/cybericebox/platform/backend/internal/model/eventConfig"
)

const (
	countResultsNotices = `SELECT count(*) FROM signal_outbox WHERE signal_type = 'participant.event.results_published' AND payload ->> 'scope_event_id' = $1::uuid::text`
	countNoticeEntries  = `SELECT count(*) FROM event_journal WHERE event_id = $1 AND action = 'results.notice_sent'`
)

func (f *standFixture) exec(t *testing.T, sql string) {
	t.Helper()
	_, err := f.db.Pool.Exec(context.Background(), sql, f.eventID)
	require.NoError(t, err)
}

// The notice is sent by hand, only after the finish and while participants see the results.
func TestResultsNotice_OnlyWhenParticipantsSeeTheFinishedResults(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	refused := func(want error) {
		t.Helper()
		_, err := f.uc.SendResultsNotice(ctx, f.eventID, f.ownerID)
		require.ErrorIs(t, err, want)
		require.Zero(t, f.count(t, countResultsNotices, f.eventID))
	}
	refused(eventConfigModel.ErrResultsNoticeNotFinished.Err()) // the event runs
	f.shiftLifecycle(t, -2*time.Hour, -time.Hour)
	f.exec(t, `UPDATE event_configs SET scoreboard_visibility = 0 WHERE event_id = $1`)
	refused(eventConfigModel.ErrResultsNoticeHidden.Err())
	f.exec(t, `UPDATE event_configs SET scoreboard_visibility = 2, results_freeze_enabled = true, results_freeze_minutes = 10, results_freeze_end_mode = 'manual' WHERE event_id = $1`)
	refused(eventConfigModel.ErrResultsNoticeFrozen.Err())

	// opening the results sends nothing by itself
	view, err := f.uc.SetResultsOpened(ctx, f.eventID, true, f.ownerID)
	require.NoError(t, err)
	require.Nil(t, view.NoticeSentAt)
	require.Positive(t, view.NoticeRecipients)
	require.Zero(t, f.count(t, countResultsNotices, f.eventID))

	var wg sync.WaitGroup
	errs := make([]error, 6)
	for i := range errs {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, errs[i] = f.uc.SendResultsNotice(ctx, f.eventID, f.ownerID)
		}()
	}
	wg.Wait()
	for _, err := range errs {
		require.NoError(t, err)
	}
	require.Equal(t, 1, f.count(t, countResultsNotices, f.eventID), "one notice for every press")
	require.Equal(t, 1, f.count(t, countNoticeEntries, f.eventID))
	view, err = f.uc.GetResultsSettings(ctx, f.eventID)
	require.NoError(t, err)
	require.NotNil(t, view.NoticeSentAt)
	// a write of the settings leaves the mark alone
	view, err = f.uc.SetResultsOpened(ctx, f.eventID, false, f.ownerID)
	require.NoError(t, err)
	require.NotNil(t, view.NoticeSentAt)

	// a finish moved later keeps the mark: the notice is not sent again
	f.shiftLifecycle(t, -10*time.Minute, time.Hour)
	require.Equal(t, eventModel.LifecycleStarted, f.lifecycleStatus(t))
	view, err = f.uc.SendResultsNotice(ctx, f.eventID, f.ownerID)
	require.NoError(t, err)
	require.NotNil(t, view.NoticeSentAt)
	require.Equal(t, 1, f.count(t, countResultsNotices, f.eventID))
}

func (f *flagAttemptFixture) lifecycleStatus(t *testing.T) eventModel.LifecycleStatus {
	t.Helper()
	view, err := f.uc.GetEventLifecycle(context.Background(), f.eventID)
	require.NoError(t, err)
	return view.Status
}

// An event whose notice went out by opening the results, while its signal is still in the outbox, counts as sent.
func TestResultsNotice_TheMigrationMarksTheNoticesStillInTheOutbox(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	f.exec(t, `INSERT INTO signal_outbox (id, signal_type, occurred_at, payload, status, available_at, created_at)
		VALUES (gen_random_uuid(), 'participant.event.results_published', now() - interval '1 day', jsonb_build_object('scope_event_id', $1::uuid::text), 'completed', now(), now())`)
	migration, err := os.ReadFile("../../delivery/repository/postgres/migrations/0289_results_notice.up.sql")
	require.NoError(t, err)
	_, backfill, found := strings.Cut(string(migration), "UPDATE event_configs c")
	require.True(t, found)
	_, err = f.db.Pool.Exec(ctx, "UPDATE event_configs c"+backfill)
	require.NoError(t, err)
	view, err := f.uc.GetResultsSettings(ctx, f.eventID)
	require.NoError(t, err)
	require.NotNil(t, view.NoticeSentAt)
}
