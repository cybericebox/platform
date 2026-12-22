package authModel

import (
	"time"

	eventModel "github.com/cybericebox/backend/internal/model/event"
	participantModel "github.com/cybericebox/backend/internal/model/participant"
)

// AllowIncompleteAccountEventSession says whether an account whose set-up is not finished may have an event-only
// session. It is the one place that decides it, for the issue of a session and for every request of one.
const AllowIncompleteAccountEventSession = false

// EventSessionState is what an event-only session depends on at this moment: the event and the person in it.
type EventSessionState struct {
	// Tag is the tag of the event's site.
	Tag       string
	Lifecycle eventModel.Lifecycle
	ArchiveAt *time.Time

	ParticipantStatus participantModel.Status
	Invited           bool
	// Staff: the person holds an access grant or an event management row, at this event or anywhere else.
	Staff bool
}

// Over reports whether the event no longer takes an event-only session: it finished, was withdrawn or archived.
func (s EventSessionState) Over(now time.Time) bool {
	for _, end := range []*time.Time{s.Lifecycle.EffectiveFinishAt(), s.Lifecycle.WithdrawAt, s.ArchiveAt} {
		if end != nil && !now.Before(*end) {
			return true
		}
	}
	return false
}

// Member reports whether the person is in the event: approved, or invited and not yet answered.
func (s EventSessionState) Member() bool {
	return s.ParticipantStatus == participantModel.StatusApproved ||
		(s.ParticipantStatus == participantModel.StatusPending && s.Invited)
}
