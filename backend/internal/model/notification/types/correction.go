package notificationTypes

import (
	"encoding/json"

	inboxModel "github.com/cybericebox/platform/backend/internal/model/notification/inbox"
)

// questionCorrectedPayload is the message to the members of a team whose question the organizers corrected.
type questionCorrectedPayload struct {
	ScopeEventID  string `var:"scope_event_id" desc:"Event identifier" default:"01900000-0000-7000-8000-000000000000"`
	EventTag      string `var:"event_tag" desc:"Event short tag" default:"ctf-2026"`
	EventName     string `var:"event_name" desc:"Event public name" default:"Cyber ICE Box CTF"`
	EventURL      string `var:"event_url" desc:"Event site link" default:"https://ctf-2026.example.org/"`
	TaskName      string `var:"task_name" desc:"The corrected question" default:"Find the flag"`
	UserID        string `var:"user_id" desc:"Recipient identifier" default:"01900000-0000-7000-8000-000000000003"`
	UserEmail     string `var:"user_email" desc:"Recipient email" default:"participant@example.org"`
	UserFirstName string `var:"user_first_name" desc:"Recipient first name" default:"Jane"`
	UserLastName  string `var:"user_last_name" desc:"Recipient last name" default:"Doe"`
	UserPicture   string `var:"user_picture" desc:"Recipient profile image URL" default:"https://example.org/avatar.png"`
	UserName      string `var:"user_name" desc:"Recipient full name" default:"Jane Doe"`
}

func (questionCorrectedPayload) NotificationType() NotificationType {
	return inboxModel.TypeQuestionCorrected
}
func (questionCorrectedPayload) NotificationChannels() []NotificationChannel {
	return []NotificationChannel{NotificationChannelInApp}
}
func (questionCorrectedPayload) Marshal() (json.RawMessage, error) { return json.RawMessage(`{}`), nil }

func init() {
	Register(questionCorrectedPayload{})
}
