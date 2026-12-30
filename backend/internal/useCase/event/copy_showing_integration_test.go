package event_test

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/userRepo"
	userModel "github.com/cybericebox/platform/backend/internal/model/user"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// A copy never opens a set earlier than its source meant it.
func TestCopyNeverOpensASetEarly(t *testing.T) {
	// copyOf copies the event as it is after prepare, and gives the showing of the copied set.
	const withPart, atTime, notChosen = 0, 1, 4
	exec := func(t *testing.T, f *standFixture, query string, args ...any) {
		t.Helper()
		_, err := f.db.Pool.Exec(context.Background(), query, args...)
		require.NoError(t, err)
	}
	copyOf := func(t *testing.T, prepare func(f *standFixture, set uuid.UUID)) (mode int, fixed, inPart bool) {
		t.Helper()
		f := newStandFixture(t)
		ctx := context.Background()
		set := f.attachSharedSet(t)
		source := f.setOf(t, set.challenges[0])
		prepare(f, source)
		admin := uuid.Must(uuid.NewV7())
		_, err := userRepo.New(f.db.Queries).Create(ctx, userModel.NewIncompleteUser(admin, "admin@showing.test", time.Now()))
		require.NoError(t, err)
		_, err = f.db.Pool.Exec(ctx, `UPDATE users SET status = 'active' WHERE id = $1`, admin)
		require.NoError(t, err)
		testhelpers.GiveRole(t, f.db, admin, "admin")
		mustOrganise(t, f, admin)
		mustUseEveryModule(t, f.db, admin)
		infra := true
		view, err := f.uc.CreateEvent(asPerson(f, ctx), event.CreateEventInput{Tag: "copy", Name: "Copy", AvailableFrom: time.Now(), CreatedBy: admin,
			InfrastructureAllowed: &infra, CopyFromEventID: f.eventID})
		require.NoError(t, err)
		require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT open_mode, open_at IS NOT NULL OR open_after_seconds IS NOT NULL, stage_id IS NOT NULL
			FROM event_exercises WHERE event_id = $1 AND status = 0
			AND exercise_id = (SELECT exercise_id FROM event_exercises WHERE id = $2)`, view.ID, source).Scan(&mode, &fixed, &inPart))
		return mode, fixed, inPart
	}

	t.Run("the part cannot be copied", func(t *testing.T) {
		mode, fixed, inPart := copyOf(t, func(f *standFixture, set uuid.UUID) {
			part := uuid.Must(uuid.NewV7())
			exec(t, f, `INSERT INTO event_stages (id, event_id, name, opens_at, created_at, updated_at)
				SELECT $2, id, 'Final', start_at + interval '20 minutes', now(), now() FROM events WHERE id = $1`, f.eventID, part)
			exec(t, f, "UPDATE event_exercises SET stage_id = $2, open_mode = $3 WHERE id = $1", set, part, withPart)
			// Publication before the availability: the moved schedule does not fit a new window.
			exec(t, f, "UPDATE events SET available_from = publish_at + interval '1 hour' WHERE id = $1", f.eventID)
		})
		require.False(t, inPart)
		require.Equal(t, notChosen, mode)
		require.False(t, fixed)
	})
	t.Run("a fixed time that is past after the shift", func(t *testing.T) {
		mode, fixed, _ := copyOf(t, func(f *standFixture, set uuid.UUID) {
			exec(t, f, "UPDATE events SET available_from = publish_at - interval '1 hour' WHERE id = $1", f.eventID)
			exec(t, f, "UPDATE event_exercises SET open_mode = $2, open_at = (SELECT available_from - interval '1 hour' FROM events WHERE id = $3) WHERE id = $1", set, atTime, f.eventID)
		})
		require.Equal(t, notChosen, mode)
		require.False(t, fixed)
	})
}
