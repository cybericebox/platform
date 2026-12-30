package signalModel

import "github.com/gofrs/uuid"

// TypeEventPublicationHeld: the publication by schedule waits, something required of the event is missing. The notice is
// platform-owned and goes to each organiser who edits the event; the subject is the one who receives it.
const TypeEventPublicationHeld Type = "event.publication.held"

// EventPublicationHeldPayload snapshots the notice of a waiting publication.
type EventPublicationHeldPayload struct {
	ScopeEventID  uuid.UUID `json:"scope_event_id"`
	SubjectUserID uuid.UUID `json:"subject_user_id"`
	EventTag      string    `json:"event_tag"`
	EventName     string    `json:"event_name"`
	ManageURL     string    `json:"manage_url"`
	PublishAt     string    `json:"publish_at"`
	Missing       string    `json:"missing"`
}

func (p *EventPublicationHeldPayload) Routing() Routing {
	subject := p.SubjectUserID
	return Routing{ScopeEventID: p.ScopeEventID, SubjectUserID: &subject}
}
