package event_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"go.uber.org/mock/gomock"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	"github.com/cybericebox/platform/backend/pkg/err"
)

func tstamp(t time.Time) pgtype.Timestamptz { return pgtype.Timestamptz{Time: t, Valid: true} }

// eventRow is an event row with a configured schedule around now: publish, start, finish, withdraw.
func eventRow(id uuid.UUID, now time.Time, publishOffset, startOffset, finishOffset, withdrawOffset time.Duration) postgres.Event {
	finish, withdraw := now.Add(finishOffset), now.Add(withdrawOffset)
	return postgres.Event{
		ID: id, Tag: "spring", InternalName: "Spring cup", Name: "Spring cup",
		AvailableFrom: now.Add(publishOffset), CreatedAt: now.Add(-48 * time.Hour),
		LifecycleConfigured: true, PublishAt: now.Add(publishOffset), StartAt: now.Add(startOffset),
		FinishAt: tstamp(finish), WithdrawAt: tstamp(withdraw),
		UpdatedAt: tstamp(now.Add(-time.Hour)),
	}
}

func isCode(t *testing.T, got error, want err.Error) {
	t.Helper()
	if got == nil || !errors.Is(got, want) {
		t.Fatalf("error = %v, want %v", got, want)
	}
}

func TestDeleteEventRefusesAPublishedEventThatHasNotFinished(t *testing.T) {
	now := time.Now()
	for name, row := range map[string]postgres.Event{
		"published": eventRow(uuid.Must(uuid.NewV7()), now, -2*time.Hour, 2*time.Hour, 6*time.Hour, 8*time.Hour),
		"running":   eventRow(uuid.Must(uuid.NewV7()), now, -48*time.Hour, -time.Hour, 6*time.Hour, 8*time.Hour),
	} {
		ctrl := gomock.NewController(t)
		q := newFormGateMock(ctrl)
		uc := newUC(q)
		q.EXPECT().GetEventByID(gomock.Any(), row.ID).Return(row, nil)
		// Nothing is deleted: no other query is expected, and the right name does not help.
		isCode(t, uc.DeleteEvent(context.Background(), row.ID, "Spring cup"), eventModel.ErrEventDeleteWhilePublished.Err())
		_ = name
	}
}

func TestDeleteEventAsksForTheEventName(t *testing.T) {
	now := time.Now()
	row := eventRow(uuid.Must(uuid.NewV7()), now, -72*time.Hour, -48*time.Hour, -24*time.Hour, -time.Hour)
	for _, name := range []string{"", "spring cup", "Other", "spring"} {
		ctrl := gomock.NewController(t)
		q := newFormGateMock(ctrl)
		uc := newUC(q)
		q.EXPECT().GetEventByID(gomock.Any(), row.ID).Return(row, nil)
		isCode(t, uc.DeleteEvent(context.Background(), row.ID, name), eventModel.ErrEventDeleteNameMismatch.Err())
	}
}

func TestDeleteEventOfAnUnknownEventIsNotFound(t *testing.T) {
	ctrl := gomock.NewController(t)
	q := newFormGateMock(ctrl)
	uc := newUC(q)
	id := uuid.Must(uuid.NewV7())
	q.EXPECT().GetEventByID(gomock.Any(), id).Return(postgres.Event{}, pgx.ErrNoRows)
	isCode(t, uc.DeleteEvent(context.Background(), id, "x"), eventModel.ErrEventNotFound.Err())
}

func TestRestoreEventBringsTheKeptScheduleBack(t *testing.T) {
	ctrl := gomock.NewController(t)
	q := newFormGateMock(ctrl)
	uc := newUC(q)
	id, actor := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	now := time.Now()
	row := eventRow(id, now, -3*time.Hour, -2*time.Hour, -time.Hour, -time.Hour+time.Microsecond)
	row.ArchiveAt = tstamp(now.Add(-time.Hour))
	start := now.Add(24 * time.Hour)
	finish := now.Add(30 * time.Hour)
	archiveAt := now.Add(72 * time.Hour)
	q.EXPECT().GetEventByID(gomock.Any(), id).Return(row, nil)
	q.EXPECT().GetEventArchiveSnapshot(gomock.Any(), id).Return(postgres.EventArchiveSnapshot{
		EventID: id, ArchivedAt: now.Add(-time.Hour), LifecycleConfigured: true, JoinPolicy: 1,
		ArchiveAt: tstamp(archiveAt), PublishAt: now.Add(-time.Hour), StartAt: start, FinishAt: tstamp(finish),
	}, nil)
	q.EXPECT().RestoreEvent(gomock.Any(), gomock.Any()).DoAndReturn(
		func(_ context.Context, arg postgres.RestoreEventParams) (int64, error) {
			if arg.ID != id || arg.UpdatedBy.UUID != actor || !arg.ExpectedUpdatedAt.Time.Equal(row.UpdatedAt.Time) {
				t.Fatalf("restore lost identity or audit fields: %+v", arg)
			}
			if !arg.StartAt.Equal(start) || !arg.FinishAt.Valid || !arg.FinishAt.Time.Equal(finish) || arg.WithdrawAt.Valid ||
				!arg.ArchiveAt.Valid || !arg.ArchiveAt.Time.Equal(archiveAt) || !arg.LifecycleConfigured || arg.JoinPolicy != 1 {
				t.Fatalf("restore must write the times kept before the archive: %+v", arg)
			}
			return 1, nil
		})
	q.EXPECT().DeleteEventArchiveSnapshot(gomock.Any(), id).Return(nil)
	got, restoreErr := uc.RestoreEvent(context.Background(), id, actor)
	if restoreErr != nil {
		t.Fatal(restoreErr)
	}
	if !got.Outcome.TimesRestored || got.Outcome.TimesLost || !got.Outcome.ArchiveAtRestored || got.Event.Status == eventModel.EventArchivedStatus {
		t.Fatalf("result = %+v", got)
	}
}

func TestRestoreEventWithoutASnapshotClearsTheWindowEndAndSaysTimesAreLost(t *testing.T) {
	ctrl := gomock.NewController(t)
	q := newFormGateMock(ctrl)
	uc := newUC(q)
	id := uuid.Must(uuid.NewV7())
	now := time.Now()
	archivedAt := now.Add(-time.Hour)
	// The shape an archive before this change left: finish at the window end, withdrawal a microsecond later.
	row := eventRow(id, now, -3*time.Hour, -2*time.Hour, -time.Hour, -time.Hour+time.Microsecond)
	row.ArchiveAt = tstamp(archivedAt)
	row.FinishAt = tstamp(archivedAt)
	row.WithdrawAt = tstamp(archivedAt.Add(time.Microsecond))
	q.EXPECT().GetEventByID(gomock.Any(), id).Return(row, nil)
	q.EXPECT().GetEventArchiveSnapshot(gomock.Any(), id).Return(postgres.EventArchiveSnapshot{}, pgx.ErrNoRows)
	q.EXPECT().RestoreEvent(gomock.Any(), gomock.Any()).DoAndReturn(
		func(_ context.Context, arg postgres.RestoreEventParams) (int64, error) {
			if arg.ArchiveAt.Valid {
				t.Fatalf("the window end must be cleared: %+v", arg)
			}
			return 1, nil
		})
	got, restoreErr := uc.RestoreEvent(context.Background(), id, uuid.Must(uuid.NewV7()))
	if restoreErr != nil {
		t.Fatal(restoreErr)
	}
	if got.Outcome.TimesRestored || !got.Outcome.TimesLost {
		t.Fatalf("outcome = %+v", got.Outcome)
	}
}

func TestRestoreEventRefusesAnEventThatIsNotArchived(t *testing.T) {
	ctrl := gomock.NewController(t)
	q := newFormGateMock(ctrl)
	uc := newUC(q)
	id := uuid.Must(uuid.NewV7())
	now := time.Now()
	q.EXPECT().GetEventByID(gomock.Any(), id).Return(eventRow(id, now, -3*time.Hour, -2*time.Hour, time.Hour, 2*time.Hour), nil)
	_, restoreErr := uc.RestoreEvent(context.Background(), id, uuid.Nil)
	isCode(t, restoreErr, eventModel.ErrEventNotArchived.Err())
}

func TestRestoreEventSurfacesAConcurrentChange(t *testing.T) {
	ctrl := gomock.NewController(t)
	q := newFormGateMock(ctrl)
	uc := newUC(q)
	id := uuid.Must(uuid.NewV7())
	now := time.Now()
	row := eventRow(id, now, -3*time.Hour, -2*time.Hour, -time.Hour, -time.Hour+time.Microsecond)
	row.ArchiveAt = tstamp(now.Add(-time.Hour))
	q.EXPECT().GetEventByID(gomock.Any(), id).Return(row, nil).Times(2)
	q.EXPECT().GetEventArchiveSnapshot(gomock.Any(), id).Return(postgres.EventArchiveSnapshot{}, pgx.ErrNoRows)
	q.EXPECT().RestoreEvent(gomock.Any(), gomock.Any()).Return(int64(0), nil)
	_, restoreErr := uc.RestoreEvent(context.Background(), id, uuid.Nil)
	isCode(t, restoreErr, eventModel.ErrEventModified.Err())
}
