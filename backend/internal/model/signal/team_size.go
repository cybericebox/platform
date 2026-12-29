package signalModel

import "github.com/gofrs/uuid"

// TypeParticipantTeamSizeChanged: new size limits leave the recipient's team outside them; the organiser chose to tell
// the captain.
const TypeParticipantTeamSizeChanged Type = "participant.team.size_changed"

// TeamSizeNoticePayload is what the message to one captain says: the limits and the captain's own team.
type TeamSizeNoticePayload struct {
	ScopeEventID  uuid.UUID `json:"scope_event_id"`
	ActorUserID   uuid.UUID `json:"actor_user_id,omitempty"`
	SubjectUserID uuid.UUID `json:"subject_user_id"`
	EventTag      string    `json:"event_tag"`
	EventName     string    `json:"event_name"`
	// TeamURL is the captain's team page on the event's site; empty when the site is unknown (no button then).
	TeamURL  string `json:"team_url"`
	TeamName string `json:"team_name"`
	// TeamSize is the number of the team's members with its word, in Ukrainian.
	TeamSize    string `json:"team_size"`
	TeamMembers int32  `json:"team_members"`
	Min         int32  `json:"min"`
	Max         int32  `json:"max"`
	// CustomText is the organiser's own text for this one sending; empty sends the text of the template.
	CustomText string `json:"custom_text,omitempty"`
}

func (p *TeamSizeNoticePayload) Routing() Routing {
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
