package event_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
	"github.com/stretchr/testify/require"

	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
)

type eventTimes struct {
	ArchiveAt, PublishAt, StartAt, FinishAt, WithdrawAt, ManualFinishedAt pgtype.Timestamptz
	Configured                                                            bool
}

func (f *standFixture) times(t *testing.T) eventTimes {
	t.Helper()
	var v eventTimes
	require.NoError(t, f.db.Pool.QueryRow(context.Background(),
		`SELECT archive_at, publish_at, start_at, finish_at, withdraw_at, manual_finished_at, lifecycle_configured FROM events WHERE id = $1`, f.eventID).
		Scan(&v.ArchiveAt, &v.PublishAt, &v.StartAt, &v.FinishAt, &v.WithdrawAt, &v.ManualFinishedAt, &v.Configured))
	return v
}

func (f *standFixture) snapshots(t *testing.T) int {
	t.Helper()
	return f.count(t, `SELECT count(*) FROM event_archive_snapshots WHERE event_id = $1`, f.eventID)
}

// A running event is not deleted; archive keeps its schedule in the same transaction, restore brings it back and
// drops the snapshot; a delete asks for the name and takes the event with its snapshot.
func TestArchiveRestoreAndDeleteOfARunningEvent(t *testing.T) {
	f := newStandFixture(t)
	ctx := context.Background()
	admin := f.ownerID
	// The part stays as it is through an archive; a restore gets the schedule back from it.
	f.onePart(t)
	original := f.times(t)

	require.ErrorIs(t, f.uc.DeleteEvent(ctx, f.eventID, "Stands"), eventModel.ErrEventDeleteWhilePublished.Err(), "running events are not deleted")
	_, err := f.uc.RestoreEvent(ctx, f.eventID, admin)
	require.ErrorIs(t, err, eventModel.ErrEventNotArchived.Err())

	archived, err := f.uc.ArchiveEvent(ctx, f.eventID, admin)
	require.NoError(t, err)
	require.Equal(t, eventModel.EventArchivedStatus, archived.Status)
	require.Equal(t, 1, f.snapshots(t), "the schedule is kept with the archive")
	require.NotEqual(t, original.FinishAt, f.times(t).FinishAt, "the archive rewrote the finish")

	restored, err := f.uc.RestoreEvent(ctx, f.eventID, admin)
	require.NoError(t, err)
	require.True(t, restored.Outcome.TimesRestored)
	require.False(t, restored.Outcome.TimesLost)
	require.NotEqual(t, eventModel.EventArchivedStatus, restored.Event.Status)
	after := f.times(t)
	require.Equal(t, original.Configured, after.Configured)
	for name, pair := range map[string][2]pgtype.Timestamptz{
		"archive_at": {original.ArchiveAt, after.ArchiveAt}, "publish_at": {original.PublishAt, after.PublishAt},
		"start_at": {original.StartAt, after.StartAt}, "finish_at": {original.FinishAt, after.FinishAt},
		"withdraw_at": {original.WithdrawAt, after.WithdrawAt}, "manual_finished_at": {original.ManualFinishedAt, after.ManualFinishedAt},
	} {
		require.Equal(t, pair[0].Valid, pair[1].Valid, name)
		if pair[0].Valid {
			require.WithinDuration(t, pair[0].Time, pair[1].Time, time.Microsecond, name)
		}
	}
	require.Zero(t, f.snapshots(t), "a restore drops the snapshot")

	_, err = f.uc.ArchiveEvent(ctx, f.eventID, admin)
	require.NoError(t, err)
	require.Error(t, f.uc.DeleteEvent(ctx, f.eventID, "Other"))
	require.True(t, errors.Is(f.uc.DeleteEvent(ctx, f.eventID, ""), eventModel.ErrEventDeleteNameMismatch.Err()))
	require.Equal(t, 1, f.count(t, `SELECT count(*) FROM events WHERE id = $1`, f.eventID), "a wrong name deletes nothing")
	require.NoError(t, f.uc.DeleteEvent(ctx, f.eventID, "Stands"))
	require.Zero(t, f.count(t, `SELECT count(*) FROM events WHERE id = $1`, f.eventID))
	require.Zero(t, f.snapshots(t), "the snapshot goes with the event")
}

// An event archived before the snapshots existed has none: it comes back without a window end and says its times
// are lost.
func TestRestoreOfAnEventArchivedBeforeSnapshotsSaysTheTimesAreLost(t *testing.T) {
	f := newStandFixture(t)
	ctx := context.Background()
	_, err := f.uc.ArchiveEvent(ctx, f.eventID, f.ownerID)
	require.NoError(t, err)
	_, err = f.db.Pool.Exec(ctx, `DELETE FROM event_archive_snapshots WHERE event_id = $1`, f.eventID)
	require.NoError(t, err)

	restored, err := f.uc.RestoreEvent(ctx, f.eventID, f.ownerID)
	require.NoError(t, err)
	require.False(t, restored.Outcome.TimesRestored)
	require.True(t, restored.Outcome.TimesLost)
	require.False(t, f.times(t).ArchiveAt.Valid, "the window end is cleared")
}
