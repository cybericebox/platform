package event_test

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/backend/internal/delivery/repository/eventManagerRepo"
	"github.com/cybericebox/backend/internal/delivery/repository/postgres"
	"github.com/cybericebox/backend/internal/delivery/repository/userRepo"
	eventManagerModel "github.com/cybericebox/backend/internal/model/eventManager"
	userModel "github.com/cybericebox/backend/internal/model/user"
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

func TestHiddenTasksShowAndIntend(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	f.run(t, `UPDATE event_challenges SET published = false`)

	view, err := f.uc.GetHiddenTasks(ctx, f.eventID)
	require.NoError(t, err)
	require.Equal(t, 2, view.Total)
	require.Equal(t, 2, view.Hidden)
	require.False(t, view.Intended)

	view, err = f.uc.IntendHiddenTasks(ctx, f.eventID)
	require.NoError(t, err)
	require.True(t, view.Intended)

	f.run(t, `UPDATE event_challenges SET published = true WHERE id = $1`, f.staticChallenge)
	view, err = f.uc.GetHiddenTasks(ctx, f.eventID)
	require.NoError(t, err)
	require.False(t, view.Intended, "the hidden set changed")

	view, err = f.uc.ShowHiddenTasks(ctx, f.eventID)
	require.NoError(t, err)
	require.Zero(t, view.Hidden)
	require.Equal(t, 1, f.journalled(t, "tasks.hidden_shown"))
}

func TestHiddenTasksNoticesGoToOwnerAndManagers(t *testing.T) {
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
	f.run(t, `UPDATE event_challenges SET published = false`)

	f.shiftLifecycle(t, 30*time.Hour, 40*time.Hour)
	f.pass(t)
	require.Zero(t, f.notices(t, "event.tasks.hidden"), "too early")

	for i, start := range []time.Duration{20 * time.Hour, 30 * time.Minute, -time.Minute} {
		f.shiftLifecycle(t, start, 40*time.Hour)
		f.pass(t)
		f.pass(t)
		require.Equal(t, 2*(i+1), f.notices(t, "event.tasks.hidden"), "owner and manager, once per moment")
	}

	_, err := f.uc.IntendHiddenTasks(ctx, f.eventID)
	require.NoError(t, err)
	f.shiftLifecycle(t, 10*time.Minute, 40*time.Hour)
	f.pass(t)
	require.Equal(t, 6, f.notices(t, "event.tasks.hidden"), "an intended set is not announced")

	// The signal has somewhere to go: both channels are subscribed by default.
	subscriptions, err := f.db.Queries.ListEffectiveEnabledSignalNotificationSubscriptions(ctx, postgres.ListEffectiveEnabledSignalNotificationSubscriptionsParams{
		ScopeEventID: f.eventID, SignalType: "event.tasks.hidden"})
	require.NoError(t, err)
	require.Len(t, subscriptions, 2)
}
