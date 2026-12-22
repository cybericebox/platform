package authModel

import (
	"time"

	eventModel "github.com/cybericebox/backend/internal/model/event"
	participantModel "github.com/cybericebox/backend/internal/model/participant"
	"github.com/cybericebox/backend/internal/model/rbac"
)

// EventSessionState is what an event-only session depends on at this moment: the event and the person in it.
type EventSessionState struct {
	// Tag is the tag of the event's site.
	Tag       string
	Lifecycle eventModel.Lifecycle
	ArchiveAt *time.Time

	ParticipantStatus participantModel.Status
	Invited           bool
	// CodeSignInOn: the event's entry code is switched on; off ends every event-only session of the event.
	CodeSignInOn bool
	// Staff: the person holds an access grant or an event management row, at this event or anywhere else.
	Staff bool
}

// EventSessionAfterFinish is how long an open event-only session outlives the finish of its event: people still read
// the results and answer the closing forms. No code is issued or taken after the finish.
const EventSessionAfterFinish = 12 * time.Hour

// over reports whether the event is past for an event-only session: withdrawn or archived, or finished more than
// afterFinish ago.
func (s EventSessionState) over(now time.Time, afterFinish time.Duration) bool {
	if finish := s.Lifecycle.EffectiveFinishAt(); finish != nil && !now.Before(finish.Add(afterFinish)) {
		return true
	}
	for _, end := range []*time.Time{s.Lifecycle.WithdrawAt, s.ArchiveAt} {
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

// EventSessionAccount is what of the account an event-only session depends on. An account whose set-up is not finished
// may have one: it takes its name and the documents first (userModel.EventStepRequired).
type EventSessionAccount struct {
	Role    rbac.Role
	Blocked bool
}

// EventSessionRefusal is why the person may not get an event-only session (a code issued or taken), nil when they may.
func EventSessionRefusal(account EventSessionAccount, state EventSessionState, now time.Time) error {
	return eventSessionRefusal(account, state, now, 0)
}

// OpenEventSessionRefusal is why an event-only session that is already open ends, nil while it lasts: as
// EventSessionRefusal, but the finish ends it only EventSessionAfterFinish later.
func OpenEventSessionRefusal(account EventSessionAccount, state EventSessionState, now time.Time) error {
	return eventSessionRefusal(account, state, now, EventSessionAfterFinish)
}

func eventSessionRefusal(account EventSessionAccount, state EventSessionState, now time.Time, afterFinish time.Duration) error {
	switch {
	case account.Role != rbac.RoleUser || state.Staff:
		return ErrAuthEventSessionStaff.Err()
	case account.Blocked:
		return ErrAuthEventSessionBlocked.Err()
	case !state.Member():
		return ErrAuthEventSessionNotMember.Err()
	case state.over(now, afterFinish):
		return ErrAuthEventSessionEventOver.Err()
	case !state.CodeSignInOn:
		return ErrAuthEventSessionDisabled.Err()
	}
	return nil
}
