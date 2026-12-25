package signalModel

import "github.com/gofrs/uuid"

const (
	TypeEventHeadAssigned Type = "event.head.assigned"
	TypeEventHeadRemoved  Type = "event.head.removed"
)

// EventHeadPayload tells one person that they became, or are no longer, the head of an event. The subject is that person;
// Note is the sentence that says how it happened.
type EventHeadPayload struct {
	ScopeEventID  uuid.UUID `json:"scope_event_id"`
	SubjectUserID uuid.UUID `json:"subject_user_id"`
	EventTag      string    `json:"event_tag"`
	EventName     string    `json:"event_name"`
	Note          string    `json:"note"`
}

func (p *EventHeadPayload) Routing() Routing {
	subject := p.SubjectUserID
	return Routing{ScopeEventID: p.ScopeEventID, SubjectUserID: &subject}
}
