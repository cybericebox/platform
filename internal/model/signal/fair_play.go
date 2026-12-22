package signalModel

import "github.com/gofrs/uuid"

// What a team hears from the jury and from the organisers about fair play: the decision of a case and the answer to a report.
const (
	// TypeParticipantFairPlayDecision: the jury decided a case about the team (not "nothing": then the team hears nothing).
	TypeParticipantFairPlayDecision Type = "participant.fair_play.decision"
	// TypeParticipantFairPlayAnswer: the answer to a report (a problem or an appeal) the team sent.
	TypeParticipantFairPlayAnswer Type = "participant.fair_play.answer"
)

// FairPlayNoticePayload is one person's copy of a message of fair play. The text is neutral and fixed by the platform (a decision) or
// written by the person who answered (a report); it names no rule and no suspicion.
type FairPlayNoticePayload struct {
	ScopeEventID  uuid.UUID `json:"scope_event_id"`
	ActorUserID   uuid.UUID `json:"actor_user_id,omitempty"`
	SubjectUserID uuid.UUID `json:"subject_user_id"`
	TeamID        uuid.UUID `json:"team_id,omitempty"`
	EventTag      string    `json:"event_tag"`
	EventName     string    `json:"event_name"`
	Message       string    `json:"message"`
}

func (p *FairPlayNoticePayload) Routing() Routing {
	routing := Routing{ScopeEventID: p.ScopeEventID}
	if p.ActorUserID != uuid.Nil {
		actor := p.ActorUserID
		routing.ActorUserID = &actor
	}
	if p.SubjectUserID != uuid.Nil {
		subject := p.SubjectUserID
		routing.SubjectUserID = &subject
	}
	if p.TeamID != uuid.Nil {
		team := p.TeamID
		routing.TeamID = &team
	}
	return routing
}
