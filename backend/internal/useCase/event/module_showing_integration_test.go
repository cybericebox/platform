package event_test

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventManagerRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/userRepo"
	eventExerciseModel "github.com/cybericebox/platform/backend/internal/model/eventExercise"
	eventManagerModel "github.com/cybericebox/platform/backend/internal/model/eventManager"
	userModel "github.com/cybericebox/platform/backend/internal/model/user"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

func (f *flagAttemptFixture) run(t *testing.T, query string, args ...any) {
	t.Helper()
	_, err := f.db.Pool.Exec(context.Background(), query, args...)
	require.NoError(t, err)
}

func (f *flagAttemptFixture) journalled(t *testing.T, action string) int {
	t.Helper()
	return f.count(t, `SELECT count(*) FROM event_journal WHERE event_id = $1 AND action = $2`, f.eventID, action)
}

func (f *flagAttemptFixture) modules(t *testing.T) []uuid.UUID {
	t.Helper()
	rows, err := f.db.Pool.Query(context.Background(), `SELECT id FROM event_exercises WHERE event_id = $1 AND status = 0`, f.eventID)
	require.NoError(t, err)
	defer rows.Close()
	var ids []uuid.UUID
	for rows.Next() {
		var id uuid.UUID
		require.NoError(t, rows.Scan(&id))
		ids = append(ids, id)
	}
	return ids
}

func showModule(ctx context.Context, uc *event.EventUseCase, eventID, id uuid.UUID, mode eventExerciseModel.OpenMode) error {
	_, err := uc.SetModulesShowing(ctx, eventID, []uuid.UUID{id}, eventExerciseModel.Showing{OpenMode: mode})
	return err
}

func TestEventHintsOneSwitch(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	f.run(t, `UPDATE event_challenges SET hints_enabled = false, hint_costs = '{"01900000-0000-7000-8000-00000000abcd": 30}'::jsonb,
		hints = '[{"id":"01900000-0000-7000-8000-00000000abcd","level":"nudge","text":"x"}]'::jsonb WHERE id = $1`, f.staticChallenge)

	view, err := f.uc.GetEventHints(ctx, f.eventID)
	require.NoError(t, err)
	require.Equal(t, 1, view.WithHints, "only tasks with hints follow the switch")
	require.Zero(t, view.Enabled)

	view, err = f.uc.SetEventHints(ctx, f.eventID, true)
	require.NoError(t, err)
	require.Equal(t, 1, view.Enabled)
	_, err = f.uc.SetEventHints(ctx, f.eventID, true)
	require.NoError(t, err)
	require.Equal(t, 1, f.journalled(t, "hints.all_switched"), "one entry for the operation, none for a no-op")
	require.Equal(t, 1, f.count(t, `SELECT count(*) FROM event_challenges WHERE id = $1 AND hint_costs->>'01900000-0000-7000-8000-00000000abcd' = '30'`, f.staticChallenge), "costs stay")
}

// The times a module shows are counted from the start at every read: a moved start moves them, an extension does not.
func TestModuleShowingCountsFromTheStart(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	ids := f.modules(t)
	require.NotEmpty(t, ids)

	_, err := f.uc.SetModulesShowing(ctx, f.eventID, ids, eventExerciseModel.Showing{OpenMode: eventExerciseModel.OpenNotChosen})
	require.NoError(t, err)
	view, err := f.uc.GetModuleShowing(ctx, f.eventID)
	require.NoError(t, err)
	require.Len(t, view.Unscheduled, len(ids))
	require.Zero(t, view.Visible)

	after := int32(3600)
	f.shiftLifecycle(t, 2*time.Hour, 40*time.Hour)
	_, err = f.uc.SetModulesShowing(ctx, f.eventID, ids, eventExerciseModel.Showing{OpenMode: eventExerciseModel.OpenAfterStart, OpenAfterSeconds: &after})
	require.NoError(t, err)
	require.Equal(t, 1+1, f.journalled(t, "tasks.showing_updated"), "one entry per operation")
	view, err = f.uc.GetModuleShowing(ctx, f.eventID)
	require.NoError(t, err)
	require.Empty(t, view.Unscheduled)
	require.NotNil(t, view.NextShowAt)
	require.WithinDuration(t, time.Now().Add(3*time.Hour), *view.NextShowAt, time.Minute)

	f.shiftLifecycle(t, -30*time.Minute, 40*time.Hour)
	view, err = f.uc.GetModuleShowing(ctx, f.eventID)
	require.NoError(t, err)
	require.Zero(t, view.Visible)
	require.WithinDuration(t, time.Now().Add(30*time.Minute), *view.NextShowAt, time.Minute, "the start moved, so did the module")

	f.shiftLifecycle(t, -90*time.Minute, 80*time.Hour)
	view, err = f.uc.GetModuleShowing(ctx, f.eventID)
	require.NoError(t, err)
	require.Equal(t, len(ids), view.Visible)

	// Gone 10 minutes after it showed: read only, still on the board.
	lasts := int32(600)
	_, err = f.uc.SetModulesShowing(ctx, f.eventID, ids, eventExerciseModel.Showing{OpenMode: eventExerciseModel.OpenAfterStart, OpenAfterSeconds: &after, CloseAfterSeconds: &lasts})
	require.NoError(t, err)
	require.Equal(t, len(ids), f.count(t, `SELECT count(*) FROM event_exercises WHERE event_id = $1
		AND event_exercise_closes_at(close_at, close_after_seconds,
			event_exercise_shown_at(event_id, stage_id, open_mode, open_at, open_after_seconds, opened_at)) < now()`, f.eventID))
}

func TestModuleNoticesGoToOwnerAndManagers(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	now := time.Now()
	for email, role := range map[string]eventManagerModel.Role{"manager@stands.test": eventManagerModel.RoleManager, "viewer@stands.test": eventManagerModel.RoleViewer} {
		u, err := userRepo.New(f.db.Queries).Create(ctx, userModel.NewIncompleteUser(uuid.Must(uuid.NewV7()), email, now))
		require.NoError(t, err)
		member, err := eventManagerModel.New(f.eventID, u.ID, role, now)
		require.NoError(t, err)
		_, err = eventManagerRepo.New(f.db.Queries).Create(ctx, member)
		require.NoError(t, err)
	}
	// Only accounts in use are told anything.
	_, err := f.db.Pool.Exec(ctx, `UPDATE users SET status = 'active'`)
	require.NoError(t, err)
	ids := f.modules(t)
	_, err = f.uc.SetModulesShowing(ctx, f.eventID, ids, eventExerciseModel.Showing{OpenMode: eventExerciseModel.OpenNotChosen})
	require.NoError(t, err)

	f.shiftLifecycle(t, 30*time.Hour, 40*time.Hour)
	f.pass(t)
	require.Zero(t, f.notices(t, "event.modules.unscheduled"), "too early")
	for i, start := range []time.Duration{20 * time.Hour, 30 * time.Minute} {
		f.shiftLifecycle(t, start, 40*time.Hour)
		f.pass(t)
		f.pass(t)
		require.Equal(t, 2*(i+1), f.notices(t, "event.modules.unscheduled"), "owner and manager, once per moment")
	}
	require.Zero(t, f.notices(t, "event.modules.none_visible"))
	f.shiftLifecycle(t, -time.Minute, 40*time.Hour)
	f.pass(t)
	f.pass(t)
	require.Equal(t, 2, f.notices(t, "event.modules.none_visible"), "started without a module")
	require.Equal(t, 4, f.notices(t, "event.modules.unscheduled"))

	// A planned first show: quiet.
	after := int32(3600)
	_, err = f.uc.SetModulesShowing(ctx, f.eventID, ids, eventExerciseModel.Showing{OpenMode: eventExerciseModel.OpenAfterStart, OpenAfterSeconds: &after})
	require.NoError(t, err)
	f.shiftLifecycle(t, -2*time.Minute, 40*time.Hour)
	f.pass(t)
	require.Equal(t, 2, f.notices(t, "event.modules.none_visible"))

	// The signals have somewhere to go: both channels are subscribed by default.
	for _, signalType := range []string{"event.modules.unscheduled", "event.modules.none_visible"} {
		subscriptions, err := f.db.Queries.ListEffectiveEnabledSignalNotificationSubscriptions(ctx, postgres.ListEffectiveEnabledSignalNotificationSubscriptionsParams{
			ScopeEventID: f.eventID, SignalType: signalType})
		require.NoError(t, err)
		require.Len(t, subscriptions, 2)
	}
}
