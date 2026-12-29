package event_test

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/userRepo"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	userModel "github.com/cybericebox/platform/backend/internal/model/user"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// A copy never publishes or starts by itself: with a window in the past the dates are left to the organiser, with one
// ahead they are a plan whose publication waits until the organiser saves it.
func TestCopyNeverPublishesOrStartsByItself(t *testing.T) {
	copyOf := func(t *testing.T, availableFrom time.Time) (*standFixture, context.Context, uuid.UUID) {
		t.Helper()
		f := newStandFixture(t)
		ctx := context.Background()
		// The source: published when it became available, started three hours later.
		f.shiftLifecycle(t, -24*time.Hour, 40*time.Hour)
		_, err := f.db.Pool.Exec(ctx, `UPDATE events SET publish_at = start_at - interval '3 hours', available_from = start_at - interval '3 hours' WHERE id = $1`, f.eventID)
		require.NoError(t, err)
		_, err = f.db.Pool.Exec(ctx, `INSERT INTO event_stages (id, event_id, name, opens_at, closes_at, created_at, updated_at)
			SELECT gen_random_uuid(), id, '', start_at, finish_at, now(), now() FROM events WHERE id = $1`, f.eventID)
		require.NoError(t, err)
		// A fixed freeze time is a date of the schedule.
		_, err = f.db.Pool.Exec(ctx, `UPDATE event_configs c SET results_freeze_enabled = true, results_freeze_start_mode = 'at_time',
			results_freeze_at = e.start_at + interval '1 hour' FROM events e WHERE e.id = c.event_id AND c.event_id = $1`, f.eventID)
		require.NoError(t, err)
		admin := uuid.Must(uuid.NewV7())
		_, err = userRepo.New(f.db.Queries).Create(ctx, userModel.NewIncompleteUser(admin, "admin@window.test", time.Now()))
		require.NoError(t, err)
		_, err = f.db.Pool.Exec(ctx, `UPDATE users SET status = 'active' WHERE id = $1`, admin)
		require.NoError(t, err)
		testhelpers.GiveRole(t, f.db, admin, "admin")
		mustOrganise(t, f, admin)
		mustUseEveryModule(t, f.db, admin)
		infra := true
		view, err := f.uc.CreateEvent(asPerson(f, ctx), event.CreateEventInput{Tag: "copy", Name: "Copy", AvailableFrom: availableFrom, CreatedBy: admin,
			InfrastructureAllowed: &infra, CopyFromEventID: f.eventID})
		require.NoError(t, err)
		return f, ctx, view.ID
	}

	t.Run("a window in the past", func(t *testing.T) {
		f, _, copyID := copyOf(t, time.Now().Add(-24*time.Hour))
		f.pass(t)
		require.Equal(t, 1, f.count(t, `SELECT count(*) FROM events WHERE id = $1 AND NOT lifecycle_configured`, copyID), "the dates are chosen anew")
		require.Zero(t, f.count(t, `SELECT count(*) FROM event_stages WHERE event_id = $1`, copyID))
		require.Equal(t, 1, f.count(t, `SELECT count(*) FROM event_configs WHERE event_id = $1 AND results_freeze_start_mode = 'before_finish' AND results_freeze_at IS NULL`, copyID), "no dates, no fixed freeze time")
	})

	t.Run("a window ahead", func(t *testing.T) {
		f, ctx, copyID := copyOf(t, time.Now())
		held := func() int {
			return f.count(t, `SELECT count(*) FROM events WHERE id = $1 AND publish_held_at IS NOT NULL`, copyID)
		}
		require.Equal(t, 1, f.count(t, `SELECT count(*) FROM events WHERE id = $1 AND lifecycle_configured AND start_at > now()`, copyID), "the dates are a plan")
		require.Equal(t, 1, f.count(t, `SELECT count(*) FROM event_configs c JOIN events e ON e.id = c.event_id
			WHERE c.event_id = $1 AND c.results_freeze_start_mode = 'at_time' AND c.results_freeze_at = e.start_at + interval '1 hour'`, copyID), "the freeze time moves with the schedule")
		f.pass(t)
		require.Equal(t, 1, held(), "the publication moment has passed, the organiser has not")
		before, err := f.uc.GetEventLifecycle(ctx, copyID)
		require.NoError(t, err)
		require.Equal(t, eventModel.LifecycleNotPublished, before.Status)
		require.Contains(t, before.PublishMissing, event.MissingCopyCheck)

		// A publication a day ahead is held just the same.
		_, err = f.db.Pool.Exec(ctx, `UPDATE events SET publish_at = now() + interval '1 hour' WHERE id = $1`, copyID)
		require.NoError(t, err)
		f.pass(t)
		require.Equal(t, 1, held())

		saved, err := f.uc.GetEventLifecycle(ctx, copyID)
		require.NoError(t, err)
		after, err := f.uc.UpdateEventLifecycle(ctx, copyID, event.UpdateLifecycleInput{JoinPolicy: saved.JoinPolicy,
			PublishAt: saved.PublishAt, WithdrawAt: saved.WithdrawAt}, f.ownerID)
		require.NoError(t, err)
		require.NotContains(t, after.PublishMissing, event.MissingCopyCheck)
		require.Equal(t, 1, f.count(t, `SELECT count(*) FROM events WHERE id = $1 AND NOT publish_unchecked`, copyID))
	})
}
