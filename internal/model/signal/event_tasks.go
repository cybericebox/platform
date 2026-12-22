package signalModel

import "github.com/gofrs/uuid"

// TypeEventTasksHidden tells an organiser that tasks are still hidden from participants around the start of the event. It
// is platform-owned (never event-overridable) and is published once per owner and manager.
const TypeEventTasksHidden Type = "event.tasks.hidden"

// EventTasksHiddenPayload snapshots the warning. The subject is the organiser who receives it.
type EventTasksHiddenPayload struct {
	ScopeEventID  uuid.UUID `json:"scope_event_id"`
	SubjectUserID uuid.UUID `json:"subject_user_id"`
	EventTag      string    `json:"event_tag"`
	EventName     string    `json:"event_name"`
	// ManageURL is the organisers' page of tasks.
	ManageURL     string    `json:"manage_url"`
	Count         int       `json:"count"`
	StartAt       string    `json:"start_at"`
}

func (p *EventTasksHiddenPayload) Routing() Routing {
	subject := p.SubjectUserID
	return Routing{ScopeEventID: p.ScopeEventID, SubjectUserID: &subject}
}
