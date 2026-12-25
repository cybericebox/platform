package event

import (
	"time"

	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventJournalModel "github.com/cybericebox/platform/backend/internal/model/eventJournal"
)

func timeFact(t *time.Time) any {
	if t == nil {
		return nil
	}
	return t.UTC()
}

// lifecycleFacts is the short before and after of a change of the schedule: only the moments and the policy that changed.
func lifecycleFacts(before, after eventModel.Lifecycle) (b, a eventJournalModel.Facts) {
	b, a = eventJournalModel.Facts{}, eventJournalModel.Facts{}
	put := func(name string, from, to any) {
		if from != to {
			b[name], a[name] = from, to
		}
	}
	moment := func(name string, from, to *time.Time) {
		if (from == nil) != (to == nil) || (from != nil && !from.Equal(*to)) {
			b[name], a[name] = timeFact(from), timeFact(to)
		}
	}
	put("join_policy", int(before.JoinPolicy), int(after.JoinPolicy))
	moment("publish_at", &before.PublishAt, &after.PublishAt)
	moment("start_at", &before.StartAt, &after.StartAt)
	moment("finish_at", before.FinishAt, after.FinishAt)
	moment("withdraw_at", before.WithdrawAt, after.WithdrawAt)
	moment("manual_finish_at", before.ManualFinishAt, after.ManualFinishAt)
	return b, a
}

// eventFacts is the short before and after of a change of the event record itself: the platform window, and whether the
// tag or the public name changed (their text is not repeated: the name is what organizers and participants read).
func eventFacts(before, after eventModel.Event) (b, a eventJournalModel.Facts) {
	b, a = eventJournalModel.Facts{}, eventJournalModel.Facts{}
	if !before.AvailableFrom.Equal(after.AvailableFrom) {
		b["available_from"], a["available_from"] = before.AvailableFrom.UTC(), after.AvailableFrom.UTC()
	}
	if !before.ArchiveAt.Equal(after.ArchiveAt) {
		b["archive_at"], a["archive_at"] = timeFact(&before.ArchiveAt), timeFact(&after.ArchiveAt)
	}
	if before.Tag != after.Tag {
		b["tag_changed"], a["tag_changed"] = false, true
	}
	if before.Name != after.Name {
		b["name_changed"], a["name_changed"] = false, true
	}
	return b, a
}
