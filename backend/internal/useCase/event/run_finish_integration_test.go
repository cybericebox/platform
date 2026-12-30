package event_test

import (
	"context"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

func (f *standFixture) eventCount(t *testing.T, sql string) (n int) {
	t.Helper()
	require.NoError(t, f.db.Pool.QueryRow(context.Background(), sql, f.eventID).Scan(&n))
	return n
}

const (
	countFinishEntries = `SELECT count(*) FROM event_journal WHERE event_id = $1 AND action = 'run.finished'`
	countAttempts      = `SELECT count(*) FROM challenge_attempts WHERE event_id = $1`
)

// The finish by hand: the moment is the server's, the schedule stays, every part of the run is closed, an answer taken
// before counts and a later one is refused, nothing reopens it.
func TestRunFinish_EndsTheRunningEvent(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	f.onePart(t)
	f.wrong(t, 1)
	before, err := f.uc.GetRunState(ctx, f.eventID)
	require.NoError(t, err)

	state, err := f.uc.FinishRun(ctx, f.eventID, f.ownerID)
	require.NoError(t, err)
	require.Equal(t, event.RunClosed, state.Event.Phase)
	require.True(t, state.Event.EndAt.Before(*before.Event.EndAt))
	require.True(t, near(*state.Event.EndAt, f.dbNow(t), 10*time.Second))

	view, err := f.uc.GetEventLifecycle(ctx, f.eventID)
	require.NoError(t, err)
	require.Equal(t, eventModel.LifecycleFinished, view.Status)
	require.True(t, view.FinishAt.Equal(*before.Event.EndAt), "the schedule stays")
	require.NotNil(t, view.ManualFinishAt)
	require.True(t, view.ManualFinishAt.Equal(*state.Event.EndAt))

	_, err = f.submit("ICE{too-late}")
	require.Error(t, err)
	require.Equal(t, 1, f.eventCount(t, countAttempts), "the answer before counts, the one after is refused")

	again, err := f.uc.FinishRun(ctx, f.eventID, f.ownerID)
	require.NoError(t, err)
	require.True(t, again.Event.EndAt.Equal(*state.Event.EndAt))
	require.Equal(t, 1, f.eventCount(t, countFinishEntries))
	items := f.journal(t, event.JournalFilter{Actions: []string{"run.finished"}})
	require.Len(t, items, 1)
	require.True(t, strings.Contains(string(items[0].After), "manual_finish_at"), string(items[0].After))

	_, err = f.uc.ExtendRun(ctx, f.eventID, event.RunExtendInput{Minutes: 30}, f.ownerID)
	require.ErrorIs(t, err, eventModel.ErrEventRunEnded.Err())
}

func TestRunFinish_OnlyWhileTheEventRuns(t *testing.T) {
	f := newStandFixture(t)
	ctx := context.Background()
	refused := func(want error) {
		t.Helper()
		_, err := f.uc.FinishRun(ctx, f.eventID, f.ownerID)
		require.ErrorIs(t, err, want)
		require.Zero(t, f.eventCount(t, countFinishEntries))
	}
	f.shiftLifecycle(t, time.Hour, 2*time.Hour) // published, before the start
	refused(eventModel.ErrEventRunNotRunning.Err())
	f.shiftLifecycle(t, -2*time.Hour, -time.Hour) // over by the schedule
	refused(eventModel.ErrEventRunEnded.Err())
	f.buttonEvent(t, -time.Minute, time.Hour, 0) // the button was not pressed
	refused(eventModel.ErrEventRunNotRunning.Err())
}

func TestRunFinish_AStaleVersionIsRefused(t *testing.T) {
	f := newStandFixture(t)
	f.shiftLifecycle(t, -time.Minute, time.Hour)
	stale := eventModel.WithExpectedVersion(context.Background(), time.Now().Add(-time.Hour))
	_, err := f.uc.FinishRun(stale, f.eventID, f.ownerID)
	require.ErrorIs(t, err, eventModel.ErrEventModified.Err())
	require.Zero(t, f.eventCount(t, countFinishEntries))
}

func TestRunFinish_TwoOrganisersAtOnce(t *testing.T) {
	f := newStandFixture(t)
	ctx := context.Background()
	f.shiftLifecycle(t, -time.Minute, time.Hour)
	var wg sync.WaitGroup
	errs, ends := make([]error, 4), make([]time.Time, 4)
	for i := range errs {
		wg.Add(1)
		go func() {
			defer wg.Done()
			state, err := f.uc.FinishRun(ctx, f.eventID, f.ownerID)
			errs[i] = err
			if err == nil {
				ends[i] = *state.Event.EndAt
			}
		}()
	}
	wg.Wait()
	for i := range errs {
		require.NoError(t, errs[i])
		require.True(t, ends[i].Equal(ends[0]), "one finish for every call")
	}
	require.Equal(t, 1, f.eventCount(t, countFinishEntries))
}

// stillRunning fails the test when done answers before the lock it must wait for is let go.
func stillRunning(t *testing.T, done <-chan error, what string) {
	t.Helper()
	select {
	case err := <-done:
		t.Fatalf("%s did not wait: %v", what, err)
	case <-time.After(500 * time.Millisecond):
	}
}

// An answer in flight (it holds the shared lock) is waited for by the finish, so its moment is before the finish.
func TestRunFinish_WaitsForTheAnswersInFlight(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	inFlight, err := f.db.Pool.Begin(ctx)
	require.NoError(t, err)
	defer func() { _ = inFlight.Rollback(ctx) }()
	_, err = inFlight.Exec(ctx, `SELECT pg_advisory_xact_lock_shared(hashtextextended('event-finish:' || $1::uuid::text, 0))`, f.eventID)
	require.NoError(t, err)
	f.wrong(t, 1) // other answers do not wait for one another
	done := make(chan error, 1)
	go func() {
		_, finishErr := f.uc.FinishRun(ctx, f.eventID, f.ownerID)
		done <- finishErr
	}()
	stillRunning(t, done, "the finish")
	require.NoError(t, inFlight.Commit(ctx))
	require.NoError(t, <-done)
}

// An answer that arrives while the finish is being written waits for it and is judged against it.
func TestRunFinish_AnAnswerDuringTheFinishIsRefused(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	finishing, err := f.db.Pool.Begin(ctx)
	require.NoError(t, err)
	defer func() { _ = finishing.Rollback(ctx) }()
	_, err = finishing.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended('event-finish:' || $1::uuid::text, 0))`, f.eventID)
	require.NoError(t, err)
	_, err = finishing.Exec(ctx, `UPDATE events SET manual_finished_at = clock_timestamp() - interval '1 second' WHERE id = $1`, f.eventID)
	require.NoError(t, err)
	done := make(chan error, 1)
	go func() {
		_, submitErr := f.uc.SubmitChallenge(ctx, f.eventID, f.captainID, f.staticChallenge, event.SubmitChallengeInput{Answer: "ICE{late}", IdempotencyKey: uuid.Must(uuid.NewV7()), ReceivedAt: time.Now()})
		done <- submitErr
	}()
	stillRunning(t, done, "the answer")
	// It holds no connection while it waits: no backend of the database stands in a queue for the lock.
	var queued int
	require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT count(*) FROM pg_locks WHERE locktype = 'advisory' AND NOT granted`).Scan(&queued))
	require.Zero(t, queued)
	require.NoError(t, finishing.Commit(ctx))
	require.Error(t, <-done)
	require.Zero(t, f.eventCount(t, countAttempts))
}

// Many people answer at the moment of the finish: the finish is not starved, every answer ends and none is left counted
// after it.
func TestRunFinish_ManyAnswersAtTheMoment(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	var wg sync.WaitGroup
	for range 40 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, _ = f.submit("ICE{wrong}")
		}()
	}
	_, err := f.uc.FinishRun(ctx, f.eventID, f.ownerID)
	require.NoError(t, err)
	wg.Wait()
	require.Zero(t, f.eventCount(t, `SELECT count(*) FROM challenge_attempts a JOIN events e ON e.id = a.event_id
		WHERE a.event_id = $1 AND a.received_at > e.manual_finished_at + interval '1 second'`))
}
