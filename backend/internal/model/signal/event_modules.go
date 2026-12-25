package signalModel

import "github.com/gofrs/uuid"

// The notices about the modules of an event around its start. They are platform-owned (never event-overridable) and are
// published once per owner and manager; the subject is the organiser who receives it.
const (
	// TypeEventModulesUnscheduled: some modules have no showing time, so they never show.
	TypeEventModulesUnscheduled Type = "event.modules.unscheduled"
	// TypeEventModulesNoneVisible: the event started, participants see no module and none is planned.
	TypeEventModulesNoneVisible Type = "event.modules.none_visible"
)

// EventModulesUnscheduledPayload snapshots the warning about modules without a showing time.
type EventModulesUnscheduledPayload struct {
	ScopeEventID  uuid.UUID `json:"scope_event_id"`
	SubjectUserID uuid.UUID `json:"subject_user_id"`
	EventTag      string    `json:"event_tag"`
	EventName     string    `json:"event_name"`
	// ManageURL is the organisers' page of modules.
	ManageURL string `json:"manage_url"`
	Count     int    `json:"count"`
	StartAt   string `json:"start_at"`
}

func (p *EventModulesUnscheduledPayload) Routing() Routing {
	subject := p.SubjectUserID
	return Routing{ScopeEventID: p.ScopeEventID, SubjectUserID: &subject}
}

// EventModulesNoneVisiblePayload snapshots the alarm of a started event without a module.
type EventModulesNoneVisiblePayload struct {
	ScopeEventID  uuid.UUID `json:"scope_event_id"`
	SubjectUserID uuid.UUID `json:"subject_user_id"`
	EventTag      string    `json:"event_tag"`
	EventName     string    `json:"event_name"`
	ManageURL     string    `json:"manage_url"`
	StartAt       string    `json:"start_at"`
}

func (p *EventModulesNoneVisiblePayload) Routing() Routing {
	subject := p.SubjectUserID
	return Routing{ScopeEventID: p.ScopeEventID, SubjectUserID: &subject}
}
