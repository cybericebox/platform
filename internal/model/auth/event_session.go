package authModel

import (
	"time"

	eventModel "github.com/cybericebox/backend/internal/model/event"
	participantModel "github.com/cybericebox/backend/internal/model/participant"
	"github.com/cybericebox/backend/internal/model/rbac"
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
	// CodeSignInOn: the event's entry code is switched on; off ends every event-only session of the event.
	CodeSignInOn bool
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

// EventSessionAccount is what of the account an event-only session depends on.
type EventSessionAccount struct {
	Role       rbac.Role
	Blocked    bool
	Incomplete bool
}

// EventSessionRefusal is why the person may not have (or keep) an event-only session, nil when they may.
func EventSessionRefusal(account EventSessionAccount, state EventSessionState, now time.Time) error {
	switch {
	case account.Role != rbac.RoleUser || state.Staff:
		return ErrAuthEventSessionStaff.Err()
	case account.Blocked:
		return ErrAuthEventSessionBlocked.Err()
	case account.Incomplete && !AllowIncompleteAccountEventSession:
		return ErrAuthEventSessionIncompleteAccount.Err()
	case !state.Member():
		return ErrAuthEventSessionNotMember.Err()
	case state.Over(now):
		return ErrAuthEventSessionEventOver.Err()
	case !state.CodeSignInOn:
		return ErrAuthEventSessionDisabled.Err()
	}
	return nil
}
