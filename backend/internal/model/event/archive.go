package eventModel

import (
	"time"

	"github.com/gofrs/uuid"
)

// ArchiveSnapshot keeps what Archive overwrites: the window end and the canonical lifecycle. Restore puts it back.
type ArchiveSnapshot struct {
	EventID    uuid.UUID
	ArchivedAt time.Time
	ArchivedBy uuid.NullUUID
	// ArchiveAt is the window end before the archive; zero means the event had no planned end.
	ArchiveAt time.Time
	Lifecycle Lifecycle
}

// SnapshotForArchive captures the event as it is before Archive changes it.
func (e Event) SnapshotForArchive(now time.Time, archivedBy uuid.UUID) ArchiveSnapshot {
	lifecycle := e.Lifecycle
	lifecycle.FinishAt = cloneTime(lifecycle.FinishAt)
	lifecycle.WithdrawAt = cloneTime(lifecycle.WithdrawAt)
	lifecycle.ManualFinishAt = cloneTime(lifecycle.ManualFinishAt)
	return ArchiveSnapshot{
		EventID:    e.ID,
		ArchivedAt: now,
		ArchivedBy: uuid.NullUUID{UUID: archivedBy, Valid: archivedBy != uuid.Nil},
		ArchiveAt:  e.ArchiveAt,
		Lifecycle:  lifecycle,
	}
}

// RestoreOutcome says what Restore could bring back.
type RestoreOutcome struct {
	// TimesRestored: the original schedule came back from the archive snapshot.
	TimesRestored bool
	// TimesLost: there is no snapshot and the archive had collapsed the schedule (an event archived before snapshots
	// were kept): the former times are gone and the schedule has to be set again.
	TimesLost bool
	// ArchiveAtRestored: the window end is the one the event had before the archive (it is cleared when that moment
	// has passed meanwhile, so the event does not archive itself again at once).
	ArchiveAtRestored bool
}

// collapsedByArchive reports whether the lifecycle has the shape Archive gives it: finish at the window end and
// withdrawal one microsecond later.
func (e Event) collapsedByArchive() bool {
	l := e.Lifecycle
	return !e.ArchiveAt.IsZero() && l.FinishAt != nil && l.WithdrawAt != nil &&
		l.FinishAt.Equal(e.ArchiveAt) && l.WithdrawAt.Equal(e.ArchiveAt.Add(time.Microsecond))
}

// Restore reopens an archived event. With the archive snapshot the window end and the lifecycle come back as they
// were; without one the window end is cleared and the lifecycle stays as the archive left it. Stands and
// reservations are not part of the event row and are never brought back here.
func (e *Event) Restore(snapshot *ArchiveSnapshot, now time.Time, updatedBy uuid.UUID) RestoreOutcome {
	var out RestoreOutcome
	if snapshot != nil {
		e.Lifecycle = snapshot.Lifecycle
		out.TimesRestored = true
		if snapshot.ArchiveAt.IsZero() || snapshot.ArchiveAt.After(now) {
			e.ArchiveAt = snapshot.ArchiveAt
			out.ArchiveAtRestored = true
		} else {
			e.ArchiveAt = time.Time{}
		}
	} else {
		out.TimesLost = e.collapsedByArchive()
		e.ArchiveAt = time.Time{}
	}
	e.UpdatedAt = now
	e.UpdatedBy = uuid.NullUUID{UUID: updatedBy, Valid: updatedBy != uuid.Nil}
	return out
}

// Deletable reports whether the event may be deleted at now: an event that is published and not yet
// finished (published or running) must first be finished or archived. An archived event, a finished or withdrawn
// one and one that was never published may go.
func (e Event) Deletable(now time.Time) bool {
	if e.Status(now) == EventArchivedStatus {
		return true
	}
	switch e.Lifecycle.Status(now) {
	case LifecyclePublished, LifecycleStarted:
		return false
	}
	return true
}

// DeleteConfirmationName is the name the person must type to delete the event: the platform name the admin panel
// shows, or the tag when the event has no platform name.
func (e Event) DeleteConfirmationName() string {
	if e.InternalName != "" {
		return e.InternalName
	}
	return e.Tag
}
