package eventModel

import (
	"testing"
	"time"

	"github.com/gofrs/uuid"
)

func scheduledEvent(t *testing.T) Event {
	t.Helper()
	publish := time.Date(2026, 3, 1, 8, 0, 0, 0, time.UTC)
	start := time.Date(2026, 3, 10, 9, 0, 0, 0, time.UTC)
	finish := time.Date(2026, 3, 10, 21, 0, 0, 0, time.UTC)
	withdraw := time.Date(2026, 3, 20, 0, 0, 0, 0, time.UTC)
	manual := time.Date(2026, 3, 10, 20, 0, 0, 0, time.UTC)
	lifecycle, err := NewLifecycle(JoinPolicyRolling, publish, start, &finish, &withdraw, &manual)
	if err != nil {
		t.Fatal(err)
	}
	return Event{
		ID: uuid.Must(uuid.NewV7()), Tag: "spring", InternalName: "Spring cup", Lifecycle: lifecycle,
		AvailableFrom: publish, ArchiveAt: time.Date(2026, 6, 1, 0, 0, 0, 0, time.UTC),
	}
}

func TestRestoreBringsTheOriginalTimesBack(t *testing.T) {
	e := scheduledEvent(t)
	original := e
	archivedAt := time.Date(2026, 3, 5, 12, 0, 0, 0, time.UTC)
	actor := uuid.Must(uuid.NewV7())
	snapshot := e.SnapshotForArchive(archivedAt, actor)
	e.Archive(archivedAt, actor)
	if e.Status(archivedAt) != EventArchivedStatus || e.Lifecycle.ManualFinishAt != nil {
		t.Fatalf("archive must close the event and drop the manual finish: %+v", e)
	}

	now := archivedAt.Add(time.Hour)
	out := e.Restore(&snapshot, now, actor)
	if !out.TimesRestored || out.TimesLost || !out.ArchiveAtRestored {
		t.Fatalf("outcome = %+v", out)
	}
	if e.Status(now) == EventArchivedStatus {
		t.Fatal("a restored event must not read as archived")
	}
	l, o := e.Lifecycle, original.Lifecycle
	if !l.PublishAt.Equal(o.PublishAt) || !l.StartAt.Equal(o.StartAt) || !l.FinishAt.Equal(*o.FinishAt) ||
		!l.WithdrawAt.Equal(*o.WithdrawAt) || !l.ManualFinishAt.Equal(*o.ManualFinishAt) || l.JoinPolicy != o.JoinPolicy || !l.Configured {
		t.Fatalf("lifecycle = %+v, want %+v", l, o)
	}
	if !e.ArchiveAt.Equal(original.ArchiveAt) {
		t.Fatalf("archive at = %v, want %v", e.ArchiveAt, original.ArchiveAt)
	}
}

func TestRestoreClearsAWindowEndThatPassedMeanwhile(t *testing.T) {
	e := scheduledEvent(t)
	archivedAt := time.Date(2026, 3, 5, 12, 0, 0, 0, time.UTC)
	snapshot := e.SnapshotForArchive(archivedAt, uuid.Nil)
	e.Archive(archivedAt, uuid.Nil)
	now := snapshot.ArchiveAt.Add(time.Hour) // the window end the event had is in the past by now
	out := e.Restore(&snapshot, now, uuid.Nil)
	if !out.TimesRestored || out.ArchiveAtRestored || !e.ArchiveAt.IsZero() {
		t.Fatalf("outcome = %+v archive at = %v", out, e.ArchiveAt)
	}
	if e.Status(now) == EventArchivedStatus {
		t.Fatal("the event must not archive itself again at once")
	}
}

func TestRestoreWithoutASnapshotSaysTheTimesAreLost(t *testing.T) {
	e := scheduledEvent(t)
	archivedAt := time.Date(2026, 3, 5, 12, 0, 0, 0, time.UTC)
	e.Archive(archivedAt, uuid.Nil) // an event archived before snapshots were kept
	out := e.Restore(nil, archivedAt.Add(time.Minute), uuid.Nil)
	if out.TimesRestored || !out.TimesLost || out.ArchiveAtRestored || !e.ArchiveAt.IsZero() {
		t.Fatalf("outcome = %+v", out)
	}
}

func TestRestoreWithoutASnapshotOfAScheduledArchiveLosesNothing(t *testing.T) {
	e := scheduledEvent(t)
	now := e.ArchiveAt.Add(time.Hour) // archived by its own window end, the lifecycle was never collapsed
	out := e.Restore(nil, now, uuid.Nil)
	if out.TimesRestored || out.TimesLost || !e.ArchiveAt.IsZero() {
		t.Fatalf("outcome = %+v", out)
	}
}

func TestDeletableOnlyWhenNotPublishedAndRunning(t *testing.T) {
	e := scheduledEvent(t)
	cases := []struct {
		name string
		now  time.Time
		want bool
	}{
		{"published, not started", time.Date(2026, 3, 2, 0, 0, 0, 0, time.UTC), false},
		{"running", time.Date(2026, 3, 10, 12, 0, 0, 0, time.UTC), false},
		{"finished manually", time.Date(2026, 3, 10, 20, 30, 0, 0, time.UTC), true},
		{"withdrawn", time.Date(2026, 3, 21, 0, 0, 0, 0, time.UTC), true},
		{"not published yet", time.Date(2026, 2, 1, 0, 0, 0, 0, time.UTC), true},
		{"archived by its window end", time.Date(2026, 6, 2, 0, 0, 0, 0, time.UTC), true},
	}
	for _, c := range cases {
		if got := e.Deletable(c.now); got != c.want {
			t.Errorf("%s: Deletable = %v, want %v", c.name, got, c.want)
		}
	}
	// An event archived early is deletable at once, whatever its lifecycle was.
	running := time.Date(2026, 3, 10, 12, 0, 0, 0, time.UTC)
	e.Archive(running, uuid.Nil)
	if !e.Deletable(running.Add(time.Second)) {
		t.Error("an archived event must be deletable")
	}
}

func TestDeleteConfirmationNameFallsBackToTheTag(t *testing.T) {
	e := Event{Tag: "spring", InternalName: "Spring cup"}
	if e.DeleteConfirmationName() != "Spring cup" {
		t.Fatalf("got %q", e.DeleteConfirmationName())
	}
	e.InternalName = ""
	if e.DeleteConfirmationName() != "spring" {
		t.Fatalf("got %q", e.DeleteConfirmationName())
	}
}
