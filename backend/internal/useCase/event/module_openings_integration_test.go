package event_test

import (
	"context"
	"encoding/json"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	eventExerciseModel "github.com/cybericebox/platform/backend/internal/model/eventExercise"
	eventManagerModel "github.com/cybericebox/platform/backend/internal/model/eventManager"
	inboxModel "github.com/cybericebox/platform/backend/internal/model/notification/inbox"
	signalModel "github.com/cybericebox/platform/backend/internal/model/signal"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// manager gives the fixture one organiser who is told about the modules.
func (f *flagAttemptFixture) manager(t *testing.T) uuid.UUID {
	t.Helper()
	id := uuid.Must(uuid.NewV7())
	f.run(t, `INSERT INTO users (id, email, status, created_at, updated_at) VALUES ($1, $2, 'active', now(), now())`, id, id.String()+"@stands.test")
	f.run(t, `INSERT INTO event_managers (event_id, user_id, role, created_at) VALUES ($1, $2, $3, now())`, f.eventID, id, eventManagerModel.RoleManager)
	return id
}

func (f *flagAttemptFixture) part(t *testing.T, name string, opens time.Time, closes *time.Time) uuid.UUID {
	t.Helper()
	id := uuid.Must(uuid.NewV7())
	f.run(t, `INSERT INTO event_stages (id, event_id, name, opens_at, closes_at, created_at, updated_at)
		VALUES ($1, $2, $3, $4, $5, now(), now())`, id, f.eventID, name, opens, closes)
	return id
}

func (f *flagAttemptFixture) movePart(t *testing.T, id uuid.UUID, opens time.Time) {
	t.Helper()
	f.run(t, `UPDATE event_stages SET opens_at = $2 WHERE id = $1`, id, opens)
}

// lastEmptyBoard is the newest notice about an empty board.
func (f *flagAttemptFixture) lastEmptyBoard(t *testing.T) signalModel.EventModulesNoneVisiblePayload {
	t.Helper()
	var raw []byte
	require.NoError(t, f.db.Pool.QueryRow(context.Background(), `SELECT payload::text FROM signal_outbox
		WHERE signal_type = 'event.modules.none_visible' ORDER BY created_at DESC, id DESC LIMIT 1`).Scan(&raw))
	var payload signalModel.EventModulesNoneVisiblePayload
	require.NoError(t, json.Unmarshal(raw, &payload))
	return payload
}

// Every part is checked before and at its own opening, also when the event has no end.
func TestModuleNoticesPerPartWithoutAnEnd(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	f.manager(t)
	now := time.Now()
	closes := now.Add(time.Hour)
	first := f.part(t, "Відбір", now.Add(-24*time.Hour), &closes)
	second := f.part(t, "Фінал", now.Add(20*time.Hour), nil)
	f.run(t, `UPDATE event_exercises SET stage_id = $2, open_mode = 0 WHERE event_id = $1`, f.eventID, first)
	// The stored start and end are those of the parts: the last one has no end.
	f.run(t, `UPDATE events SET start_at = $2, publish_at = $2, finish_at = NULL WHERE id = $1`, f.eventID, now.Add(-24*time.Hour))

	const signal = "event.modules.none_visible"
	f.pass(t)
	f.pass(t)
	require.Equal(t, 1, f.notices(t, signal), "a day before the second part")
	payload := f.lastEmptyBoard(t)
	require.Equal(t, second, payload.PartID)
	require.Equal(t, "завдань ще немає", payload.Reason)
	require.Equal(t, "На старті не буде завдань", payload.Headline)
	require.Contains(t, payload.Sentence, "починається «Фінал», але жодне завдання не відкриється: завдань ще немає.")
	require.Contains(t, payload.SentenceEn, "«Фінал» starts on ")

	view, err := f.uc.GetModuleShowing(ctx, f.eventID)
	require.NoError(t, err)
	require.NotNil(t, view.Empty)
	require.Equal(t, event.EmptyNoModules, view.Empty.Reason)
	require.Equal(t, second, *view.Empty.PartID)

	f.run(t, `UPDATE event_stages SET closes_at = now() + interval '20 minutes' WHERE id = $1`, first)
	f.movePart(t, second, time.Now().Add(30*time.Minute))
	f.pass(t)
	require.Equal(t, 2, f.notices(t, signal), "an hour before")

	f.run(t, `UPDATE event_stages SET closes_at = now() - interval '2 minutes' WHERE id = $1`, first)
	f.movePart(t, second, time.Now().Add(-time.Minute))
	f.pass(t)
	f.pass(t)
	require.Equal(t, 3, f.notices(t, signal), "at the opening")
	payload = f.lastEmptyBoard(t)
	require.Equal(t, "Учасники не бачать завдань", payload.Headline)
	require.Equal(t, "«Фінал» вже триває, але жодного завдання не видно: завдань ще немає.", payload.Sentence)
}

// A first task planned after the opening on purpose: the note a day before and the line on the board, no alarm later.
func TestModuleNoticesPlannedLater(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	f.manager(t)
	after := int32(3600)
	_, err := f.uc.SetModulesShowing(ctx, f.eventID, f.modules(t), eventExerciseModel.Showing{OpenMode: eventExerciseModel.OpenAfterStart, OpenAfterSeconds: &after})
	require.NoError(t, err)

	const signal = "event.modules.none_visible"
	f.shiftLifecycle(t, 20*time.Hour, 40*time.Hour)
	f.pass(t)
	require.Equal(t, 1, f.notices(t, signal))
	require.Contains(t, f.lastEmptyBoard(t).Sentence, "починається захід, але жодне завдання не відкриється: перші завдання відкриються ")
	for _, start := range []time.Duration{30 * time.Minute, -time.Minute} {
		f.shiftLifecycle(t, start, 40*time.Hour)
		f.pass(t)
		require.Equal(t, 1, f.notices(t, signal), "planned on purpose")
		view, viewErr := f.uc.GetModuleShowing(ctx, f.eventID)
		require.NoError(t, viewErr)
		require.NotNil(t, view.Empty)
		require.Equal(t, event.EmptyLater, view.Empty.Reason)
		require.NotNil(t, view.Empty.OpensAt)
		require.Len(t, view.Empty.ModuleIDs, 2)
	}
}

// The notice closes itself once a task is on the board for the opening it is about.
func TestModuleNoticeClosesItself(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	organiser := f.manager(t)
	ids := f.modules(t)
	all := func(mode eventExerciseModel.OpenMode) {
		_, err := f.uc.SetModulesShowing(ctx, f.eventID, ids, eventExerciseModel.Showing{OpenMode: mode})
		require.NoError(t, err)
	}
	all(eventExerciseModel.OpenNotChosen)
	f.shiftLifecycle(t, 20*time.Hour, 40*time.Hour)
	ref := inboxModel.ModulesRef(f.eventID, uuid.Nil)
	f.run(t, `INSERT INTO in_app_notifications (id, user_id, title, body, notification_type, category, action_required, subject_ref)
		VALUES ($1, $2, 't', 'b', 'event.modules.none_visible', 'requests', true, $3)`, uuid.Must(uuid.NewV7()), organiser, ref)
	open := func() int {
		return f.count(t, `SELECT count(*) FROM in_app_notifications WHERE subject_ref = $1 AND resolved_at IS NULL`, ref)
	}

	f.pass(t)
	require.Equal(t, 1, open(), "still nothing to see")
	all(eventExerciseModel.OpenWithPart)
	f.pass(t)
	require.Zero(t, open())
	require.Equal(t, 1, f.count(t, `SELECT count(*) FROM in_app_notifications WHERE subject_ref = $1 AND resolution = 'fixed' AND read_at IS NOT NULL`, ref))
}

// A task hidden one by one and a button nobody pressed leave the board empty; a module of the whole event keeps the
// board of a later part from being empty.
func TestModuleShowingEmptyReasons(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	ids := f.modules(t)
	reason := func() string {
		view, err := f.uc.GetModuleShowing(ctx, f.eventID)
		require.NoError(t, err)
		if view.Empty == nil {
			return ""
		}
		return view.Empty.Reason
	}
	all := func(mode eventExerciseModel.OpenMode) {
		_, err := f.uc.SetModulesShowing(ctx, f.eventID, ids, eventExerciseModel.Showing{OpenMode: mode})
		require.NoError(t, err)
	}
	all(eventExerciseModel.OpenWithPart)
	require.Empty(t, reason())
	all(eventExerciseModel.OpenByButton)
	require.Equal(t, event.EmptyByButton, reason())
	all(eventExerciseModel.OpenNotChosen)
	require.Equal(t, event.EmptyNotChosen, reason())
	all(eventExerciseModel.OpenWithPart)
	f.run(t, `UPDATE event_challenges SET published = false`)
	require.Equal(t, event.EmptyHidden, reason())
}
