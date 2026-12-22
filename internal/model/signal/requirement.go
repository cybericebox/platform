package signalModel

import "github.com/gofrs/uuid"

// What a person hears about a requirement they have not finished: a reminder (before the deadline or by the organiser's
// hand) and the note that the deadline has passed. Nobody whose answer waits for a check is written to.
const (
	// TypeParticipantRequirementReminder: an organiser reminds a person of a form that has no deadline (or none worth naming).
	TypeParticipantRequirementReminder Type = "participant.requirement.reminder"
	// TypeParticipantRequirementDeadlineNear: the deadline is close (the automatic one, or by hand while it is ahead).
	TypeParticipantRequirementDeadlineNear Type = "participant.requirement.deadline_near"
	TypeParticipantRequirementOverdue      Type = "participant.requirement.overdue"
)

// RequirementNoticePayload is one person's copy of a reminder. The deadline is already in Kyiv time and empty when the
// requirement has none.
type RequirementNoticePayload struct {
	ScopeEventID  uuid.UUID `json:"scope_event_id"`
	ActorUserID   uuid.UUID `json:"actor_user_id,omitempty"`
	SubjectUserID uuid.UUID `json:"subject_user_id"`
	EventTag      string    `json:"event_tag"`
	EventName     string    `json:"event_name"`
	EventURL      string    `json:"event_url,omitempty"`
	FormTitle     string    `json:"form_title"`
	DeadlineAt    string    `json:"deadline_at,omitempty"`
}

func (p *RequirementNoticePayload) Routing() Routing {
	routing := Routing{ScopeEventID: p.ScopeEventID}
	if p.ActorUserID != uuid.Nil {
		actor := p.ActorUserID
		routing.ActorUserID = &actor
	}
	if p.SubjectUserID != uuid.Nil {
		subject := p.SubjectUserID
		routing.SubjectUserID = &subject
	}
	return routing
}
