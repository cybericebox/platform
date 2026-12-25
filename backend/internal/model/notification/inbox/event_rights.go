package inboxModel

import "github.com/cybericebox/platform/backend/internal/authz/rights"

// eventStaffRights names, for every notification about an event that goes to its organisers, the right the notice is
// about: only holders of that right through a role at the event get it.
var eventStaffRights = map[string]rights.Right{
	TypeApplicationSubmitted: rights.EventParticipantsEdit,

	"event.lab.failed":    rights.EventLabsView,
	TypeLabRevealTimedOut: rights.EventLabsView,
	TypeReservationEnding: rights.EventLabsView,

	"event.modules.unscheduled":  rights.EventTasksShow,
	"event.modules.none_visible": rights.EventTasksShow,

	TypeRegistrySecretBroken:   rights.EventRegistryEdit,
	TypeRegistrySecretRestored: rights.EventRegistryEdit,

	// The organisers get their own copy of these announcements to the participants.
	"participant.event.start_reminder": rights.EventRun,
	"participant.event.finished":       rights.EventRun,
	TypeResultsPublished:               rights.EventResultsEdit,
}

// eventPersonalNotices are the notifications about an event that go to the person they are about, or to the
// participants an audience names: no right decides who gets them.
var eventPersonalNotices = map[string]bool{
	"event.manager.assigned": true,
	"event.head.assigned":    true,
	"event.head.removed":     true,

	"participant.approval_registration.submitted": true,
	"participant.approval_registration.approved":  true,
	"participant.approval_registration.rejected":  true,
	"participant.open_registration.completed":     true,
	"participant.invitation.sent":                 true,
	"participant.team_invitation.sent":            true,
	"participant.invitation.accepted":             true,
	"participant.invitation.declined":             true,
	"participant.invitation.revoked":              true,
	"participant.invitation.expired":              true,
	"participant.fair_play.decision":              true,
	"participant.fair_play.answer":                true,
	"participant.requirement.reminder":            true,
	"participant.requirement.deadline_near":       true,
	"participant.requirement.overdue":             true,
	TypeQuestionCorrected:                         true,
}

// EventStaffRight is the right whose holders at an event are told about a notice of this type. A notice nobody named a
// right for goes to those who run the event: the holders of its settings, the owner among them.
func EventStaffRight(notificationType string) rights.Right {
	if right, ok := eventStaffRights[notificationType]; ok {
		return right
	}
	return rights.EventSettingsEdit
}

// ListedForAnEvent reports whether the type is in the table of who is told about an event.
func ListedForAnEvent(notificationType string) bool {
	_, staff := eventStaffRights[notificationType]
	return staff || eventPersonalNotices[notificationType]
}
