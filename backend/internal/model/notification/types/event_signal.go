package notificationTypes

import (
	"encoding/json"

	signalModel "github.com/cybericebox/platform/backend/internal/model/signal"
	"github.com/cybericebox/platform/backend/internal/model/usertext"
)

// eventSignalPayload is the code-owned variable contract for every initial
// participant lifecycle signal. The planner creates the concrete per-recipient
// DefaultPayload; this prototype exists for channel support and editor-safe
// variable discovery before a planner instance is constructed.
type eventSignalPayload struct {
	Type          NotificationType
	ScopeEventID  string `var:"scope_event_id" desc:"Event identifier" default:"01900000-0000-7000-8000-000000000000"`
	ActorUserID   string `var:"actor_user_id" desc:"User who caused the event" default:"01900000-0000-7000-8000-000000000001"`
	SubjectUserID string `var:"subject_user_id" desc:"Participant affected by the event" default:"01900000-0000-7000-8000-000000000002"`
	EventTag      string `var:"event_tag" desc:"Event short tag" default:"ctf-2026"`
	EventName     string `var:"event_name" desc:"Event name" default:"Cyber ICE Box CTF"`
	EventURL      string `var:"event_url" desc:"Event site link" default:"https://ctf-2026.example.org/"`
	Registration  string `var:"registration" desc:"Registration route" default:"open"`
	UserID        string `var:"user_id" desc:"Recipient identifier" default:"01900000-0000-7000-8000-000000000003"`
	UserEmail     string `var:"user_email" desc:"Recipient email" default:"participant@example.org"`
	UserFirstName string `var:"user_first_name" desc:"Recipient first name" default:"Jane"`
	UserLastName  string `var:"user_last_name" desc:"Recipient last name" default:"Doe"`
	UserPicture   string `var:"user_picture" desc:"Recipient profile image URL" default:"https://example.org/avatar.png"`
	UserName      string `var:"user_name" desc:"Recipient full name" default:"Jane Doe"`
}

type eventManagerSignalPayload struct {
	ScopeEventID  string `var:"scope_event_id" desc:"Event identifier" default:"01900000-0000-7000-8000-000000000000"`
	SubjectUserID string `var:"subject_user_id" desc:"User assigned to the event" default:"01900000-0000-7000-8000-000000000002"`
	EventTag      string `var:"event_tag" desc:"Event short tag" default:"ctf-2026"`
	EventName     string `var:"event_name" desc:"Event public name" default:"Cyber ICE Box CTF"`
	EventURL      string `var:"event_url" desc:"Event site link, ends with a slash (the staff pages are under manage/)" default:"https://ctf-2026.example.org/"`
	ManagerRole   string `var:"manager_role" desc:"Assigned event role code" default:"moderator"`
	RoleName      string `var:"role_name" desc:"Assigned event role label"`
	UserID        string `var:"user_id" desc:"Recipient identifier" default:"01900000-0000-7000-8000-000000000003"`
	UserEmail     string `var:"user_email" desc:"Recipient email" default:"participant@example.org"`
	UserFirstName string `var:"user_first_name" desc:"Recipient first name" default:"Jane"`
	UserLastName  string `var:"user_last_name" desc:"Recipient last name" default:"Doe"`
	UserPicture   string `var:"user_picture" desc:"Recipient profile image URL" default:"https://example.org/avatar.png"`
	UserName      string `var:"user_name" desc:"Recipient full name" default:"Jane Doe"`
}

// eventHeadSignalPayload is the variable contract of the two notices about the head of an event (platform templates only).
type eventHeadSignalPayload struct {
	Type          NotificationType
	ScopeEventID  string `var:"scope_event_id" desc:"Event identifier" default:"01900000-0000-7000-8000-000000000000"`
	SubjectUserID string `var:"subject_user_id" desc:"The person the notice is about" default:"01900000-0000-7000-8000-000000000002"`
	EventTag      string `var:"event_tag" desc:"Event short tag" default:"ctf-2026"`
	EventName     string `var:"event_name" desc:"Event public name" default:"Cyber ICE Box CTF"`
	EventURL      string `var:"event_url" desc:"Event site link, ends with a slash" default:"https://ctf-2026.example.org/"`
	Note          string `var:"note" desc:"How the change happened, one sentence"`
	UserID        string `var:"user_id" desc:"Recipient identifier" default:"01900000-0000-7000-8000-000000000003"`
	UserEmail     string `var:"user_email" desc:"Recipient email" default:"participant@example.org"`
	UserFirstName string `var:"user_first_name" desc:"Recipient first name" default:"Jane"`
	UserLastName  string `var:"user_last_name" desc:"Recipient last name" default:"Doe"`
	UserPicture   string `var:"user_picture" desc:"Recipient profile image URL" default:"https://example.org/avatar.png"`
	UserName      string `var:"user_name" desc:"Recipient full name" default:"Jane Doe"`
}

// eventLabFailedSignalPayload is the variable contract of the moderator-facing
// laboratory failure signal "Laboratory failed" (platform templates only).
type eventLabFailedSignalPayload struct {
	ScopeEventID  string `var:"scope_event_id" desc:"Event identifier" default:"01900000-0000-7000-8000-000000000000"`
	SubjectUserID string `var:"subject_user_id" desc:"Notified event manager" default:"01900000-0000-7000-8000-000000000002"`
	EventTag      string `var:"event_tag" desc:"Event short tag" default:"ctf-2026"`
	EventName     string `var:"event_name" desc:"Event public name" default:"Cyber ICE Box CTF"`
	TeamID        string `var:"team_id" desc:"Team identifier" default:"01900000-0000-7000-8000-000000000004"`
	TeamName      string `var:"team_name" desc:"Team name" default:"Blue Team"`
	Reason        string `var:"reason" desc:"Laboratory failure reason" default:"Laboratory reported phase Failed"`
	UserID        string `var:"user_id" desc:"Recipient identifier" default:"01900000-0000-7000-8000-000000000003"`
	UserEmail     string `var:"user_email" desc:"Recipient email" default:"moderator@example.org"`
	UserFirstName string `var:"user_first_name" desc:"Recipient first name" default:"Jane"`
	UserLastName  string `var:"user_last_name" desc:"Recipient last name" default:"Doe"`
	UserPicture   string `var:"user_picture" desc:"Recipient profile image URL" default:"https://example.org/avatar.png"`
	UserName      string `var:"user_name" desc:"Recipient full name" default:"Jane Doe"`
}

// eventModulesUnscheduledSignalPayload is the variable contract of the warning about modules without a show time.
type eventModulesUnscheduledSignalPayload struct {
	ScopeEventID  string `var:"scope_event_id" desc:"Event identifier" default:"01900000-0000-7000-8000-000000000000"`
	SubjectUserID string `var:"subject_user_id" desc:"Organiser who receives the warning" default:"01900000-0000-7000-8000-000000000002"`
	EventTag      string `var:"event_tag" desc:"Event short tag" default:"ctf-2026"`
	EventName     string `var:"event_name" desc:"Event name" default:"Cyber ICE Box CTF"`
	ManageURL     string `var:"manage_url" desc:"Organisers' page of the exercises" default:"https://ctf-2026.example.org/manage/modules"`
	Count         string `var:"count" desc:"Number of exercises without a show time" default:"3"`
	StartAt       string `var:"start_at" desc:"Event start (Kyiv time)" default:"01.10.2026 10:00"`
	UserID        string `var:"user_id" desc:"Recipient identifier" default:"01900000-0000-7000-8000-000000000003"`
	UserEmail     string `var:"user_email" desc:"Recipient email" default:"moderator@example.org"`
	UserFirstName string `var:"user_first_name" desc:"Recipient first name" default:"Jane"`
	UserLastName  string `var:"user_last_name" desc:"Recipient last name" default:"Doe"`
	UserPicture   string `var:"user_picture" desc:"Recipient profile image URL" default:"https://example.org/avatar.png"`
	UserName      string `var:"user_name" desc:"Recipient full name" default:"Jane Doe"`
}

// eventModulesNoneVisibleSignalPayload is the variable contract of the notice about a part with no task to see.
type eventModulesNoneVisibleSignalPayload struct {
	ScopeEventID  string `var:"scope_event_id" desc:"Event identifier" default:"01900000-0000-7000-8000-000000000000"`
	SubjectUserID string `var:"subject_user_id" desc:"Organiser who receives the warning" default:"01900000-0000-7000-8000-000000000002"`
	EventTag      string `var:"event_tag" desc:"Event short tag" default:"ctf-2026"`
	EventName     string `var:"event_name" desc:"Event name" default:"Cyber ICE Box CTF"`
	ManageURL     string `var:"manage_url" desc:"Organisers' page of the exercises" default:"https://ctf-2026.example.org/manage/modules"`
	StartAt       string `var:"start_at" desc:"Event start (Kyiv time)" default:"01.10.2026 10:00"`
	PartName      string `var:"part_name" desc:"Part of the event, or the event itself" default:"the event"`
	Reason        string `var:"reason" desc:"Why no task is visible" default:"there are no tasks yet"`
	Headline      string `var:"headline" desc:"Heading of the notice" default:"No tasks at the start"`
	Sentence      string `var:"sentence" desc:"The notice, one sentence" default:"The event starts on 01.10.2026 10:00, but no task will open: there are no tasks yet."`
	HeadlineEn    string `var:"headline_en" desc:"Heading of the notice in English" default:"No tasks at the start"`
	SentenceEn    string `var:"sentence_en" desc:"The notice in English, one sentence" default:"The event starts on 01.10.2026 10:00, but no task will open: there are no tasks yet."`
	UserID        string `var:"user_id" desc:"Recipient identifier" default:"01900000-0000-7000-8000-000000000003"`
	UserEmail     string `var:"user_email" desc:"Recipient email" default:"moderator@example.org"`
	UserFirstName string `var:"user_first_name" desc:"Recipient first name" default:"Jane"`
	UserLastName  string `var:"user_last_name" desc:"Recipient last name" default:"Doe"`
	UserPicture   string `var:"user_picture" desc:"Recipient profile image URL" default:"https://example.org/avatar.png"`
	UserName      string `var:"user_name" desc:"Recipient full name" default:"Jane Doe"`
}

// eventPublicationHeldSignalPayload is the variable contract of the notice of a waiting publication.
type eventPublicationHeldSignalPayload struct {
	ScopeEventID  string `var:"scope_event_id" desc:"Event identifier" default:"01900000-0000-7000-8000-000000000000"`
	SubjectUserID string `var:"subject_user_id" desc:"Organiser who receives the warning" default:"01900000-0000-7000-8000-000000000002"`
	EventTag      string `var:"event_tag" desc:"Event short tag" default:"ctf-2026"`
	EventName     string `var:"event_name" desc:"Event name" default:"Cyber ICE Box CTF"`
	ManageURL     string `var:"manage_url" desc:"Organisers' preparation page" default:"https://ctf-2026.example.org/manage/setup"`
	PublishAt     string `var:"publish_at" desc:"Planned publication (Kyiv time)" default:"01.10.2026 10:00"`
	Missing       string `var:"missing" desc:"What is still missing" default:"main page"`
	UserID        string `var:"user_id" desc:"Recipient identifier" default:"01900000-0000-7000-8000-000000000003"`
	UserEmail     string `var:"user_email" desc:"Recipient email" default:"moderator@example.org"`
	UserFirstName string `var:"user_first_name" desc:"Recipient first name" default:"Jane"`
	UserLastName  string `var:"user_last_name" desc:"Recipient last name" default:"Doe"`
	UserPicture   string `var:"user_picture" desc:"Recipient profile image URL" default:"https://example.org/avatar.png"`
	UserName      string `var:"user_name" desc:"Recipient full name" default:"Jane Doe"`
}

func (eventModulesUnscheduledSignalPayload) NotificationType() NotificationType {
	return NotificationType(signalModel.TypeEventModulesUnscheduled)
}
func (eventModulesUnscheduledSignalPayload) NotificationChannels() []NotificationChannel {
	return []NotificationChannel{NotificationChannelEmail, NotificationChannelInApp}
}
func (eventModulesUnscheduledSignalPayload) Marshal() (json.RawMessage, error) {
	return json.RawMessage(`{}`), nil
}

func (eventModulesNoneVisibleSignalPayload) NotificationType() NotificationType {
	return NotificationType(signalModel.TypeEventModulesNoneVisible)
}
func (eventModulesNoneVisibleSignalPayload) NotificationChannels() []NotificationChannel {
	return []NotificationChannel{NotificationChannelEmail, NotificationChannelInApp}
}
func (eventModulesNoneVisibleSignalPayload) Marshal() (json.RawMessage, error) {
	return json.RawMessage(`{}`), nil
}

func (eventPublicationHeldSignalPayload) NotificationType() NotificationType {
	return NotificationType(signalModel.TypeEventPublicationHeld)
}
func (eventPublicationHeldSignalPayload) NotificationChannels() []NotificationChannel {
	return []NotificationChannel{NotificationChannelEmail, NotificationChannelInApp}
}
func (eventPublicationHeldSignalPayload) Marshal() (json.RawMessage, error) {
	return json.RawMessage(`{}`), nil
}

func (eventLabFailedSignalPayload) NotificationType() NotificationType {
	return NotificationType(signalModel.TypeEventLabFailed)
}
func (eventLabFailedSignalPayload) NotificationChannels() []NotificationChannel {
	return []NotificationChannel{NotificationChannelEmail, NotificationChannelInApp}
}
func (eventLabFailedSignalPayload) Marshal() (json.RawMessage, error) {
	return json.RawMessage(`{}`), nil
}

func (eventManagerSignalPayload) NotificationType() NotificationType {
	return NotificationType(signalModel.TypeEventManagerAssigned)
}
func (eventManagerSignalPayload) NotificationChannels() []NotificationChannel {
	return []NotificationChannel{NotificationChannelEmail, NotificationChannelInApp}
}
func (eventManagerSignalPayload) Marshal() (json.RawMessage, error) {
	return json.RawMessage(`{}`), nil
}

func (p eventHeadSignalPayload) NotificationType() NotificationType { return p.Type }
func (eventHeadSignalPayload) NotificationChannels() []NotificationChannel {
	return []NotificationChannel{NotificationChannelEmail, NotificationChannelInApp}
}
func (eventHeadSignalPayload) Marshal() (json.RawMessage, error) { return json.RawMessage(`{}`), nil }

func (p eventSignalPayload) NotificationType() NotificationType { return p.Type }
func (eventSignalPayload) NotificationChannels() []NotificationChannel {
	return []NotificationChannel{NotificationChannelEmail, NotificationChannelInApp}
}
func (eventSignalPayload) Marshal() (json.RawMessage, error) { return json.RawMessage(`{}`), nil }

func init() {
	Register(eventManagerSignalPayload{})
	// The role label placeholder is Ukrainian text: it comes from the text module, not from a struct tag.
	setDescriptorDefault(NotificationType(signalModel.TypeEventManagerAssigned), "role_name", usertext.RoleModerator)
	Register(eventLabFailedSignalPayload{})
	for _, typ := range []signalModel.Type{signalModel.TypeEventHeadAssigned, signalModel.TypeEventHeadRemoved} {
		Register(eventHeadSignalPayload{Type: NotificationType(typ)})
		setDescriptorDefault(NotificationType(typ), "note", usertext.HeadAssignedNote)
	}
	Register(eventModulesUnscheduledSignalPayload{})
	Register(eventModulesNoneVisibleSignalPayload{})
	Register(eventPublicationHeldSignalPayload{})
	for _, typ := range eventScopedSignals {
		Register(eventSignalPayload{Type: NotificationType(typ)})
	}
	// Invitation emails contain a recipient-specific setup or join link. Other
	// participant signals do not guarantee this variable.
	invitationType := NotificationType(signalModel.TypeParticipantInvitationSent)
	teamInvitationType := NotificationType(signalModel.TypeParticipantTeamInvitationSent)
	for _, typ := range []NotificationType{invitationType, teamInvitationType} {
		descriptorsByType[typ] = append(descriptorsByType[typ],
			VariableDescriptor{Name: "invite_url", Description: "Link to the event, or to create the account first", Default: "https://ctf-2026.example.org/"},
			VariableDescriptor{Name: "next_step", Description: "What the added person does next", Default: usertext.AddedSignInAndAgree},
			VariableDescriptor{Name: "open_label", Description: "Text of the button", Default: usertext.AddedOpenEvent},
			VariableDescriptor{Name: "bell_rules", Description: "The note about the rules inside the site", Default: usertext.AddedBellRules},
		)
	}
	// Event-wide notices link to the Event site and carry its times.
	for _, typ := range []signalModel.Type{signalModel.TypeParticipantEventStartReminder, signalModel.TypeParticipantEventFinished} {
		noticeType := NotificationType(typ)
		descriptorsByType[noticeType] = append(descriptorsByType[noticeType],
			VariableDescriptor{Name: "start_at", Description: "Event start (Kyiv time)", Default: "01.10.2026 10:00"},
		)
	}
	reminderType := NotificationType(signalModel.TypeParticipantEventStartReminder)
	descriptorsByType[reminderType] = append(descriptorsByType[reminderType], VariableDescriptor{
		Name: "hours_left", Description: "Hours before the start", Default: "24",
	})
	finishedType := NotificationType(signalModel.TypeParticipantEventFinished)
	descriptorsByType[finishedType] = append(descriptorsByType[finishedType], VariableDescriptor{
		Name: "finish_at", Description: "Event finish (Kyiv time)", Default: "01.10.2026 18:00",
	})
	// The message about a new team size names the limits and the recipient's team.
	teamSizeType := NotificationType(signalModel.TypeParticipantTeamSizeChanged)
	descriptorsByType[teamSizeType] = append(descriptorsByType[teamSizeType],
		VariableDescriptor{Name: "team_name", Description: "The recipient's team", Default: "Blue Team"},
		VariableDescriptor{Name: "team_url", Description: "The team page on the event site", Default: "https://ctf-2026.example.org/profile"},
		VariableDescriptor{Name: "team_size", Description: "Members of that team, with the word", Default: usertext.Members(5)},
		VariableDescriptor{Name: "team_members", Description: "Members of that team, the number only", Default: "5"},
		VariableDescriptor{Name: "min", Description: "The smallest team", Default: "1"},
		VariableDescriptor{Name: "max", Description: "The largest team", Default: "4"},
	)
	// A message of fair play carries its own neutral text.
	for _, typ := range []signalModel.Type{signalModel.TypeParticipantFairPlayDecision, signalModel.TypeParticipantFairPlayAnswer} {
		noticeType := NotificationType(typ)
		descriptorsByType[noticeType] = append(descriptorsByType[noticeType],
			VariableDescriptor{Name: "message", Description: "The text of the message to the team", Default: "The jury has looked at the course of the event."},
		)
	}
	// A reminder of a requirement names the form and, when there is one, its deadline.
	for _, typ := range []signalModel.Type{signalModel.TypeParticipantRequirementReminder, signalModel.TypeParticipantRequirementDeadlineNear, signalModel.TypeParticipantRequirementOverdue} {
		noticeType := NotificationType(typ)
		descriptorsByType[noticeType] = append(descriptorsByType[noticeType],
			VariableDescriptor{Name: "form_title", Description: "The title of the form", Default: "Participant agreement"},
		)
		if typ != signalModel.TypeParticipantRequirementReminder {
			descriptorsByType[noticeType] = append(descriptorsByType[noticeType],
				VariableDescriptor{Name: "deadline_at", Description: "The deadline (Kyiv time)", Default: "01.10.2026 10:00"})
		}
	}
	descriptorsByType[teamInvitationType] = append(descriptorsByType[teamInvitationType],
		VariableDescriptor{Name: "team_name", Description: "Team of the added person", Default: "Blue Team"},
		VariableDescriptor{Name: "team_url", Description: "Event team page link", Default: "https://ctf-2026.example.org/team"},
	)
}

// setDescriptorDefault sets the preview placeholder of one registered variable.
func setDescriptorDefault(t NotificationType, name, value string) {
	ds := descriptorsByType[t]
	for i := range ds {
		if ds[i].Name == name {
			ds[i].Default = value
		}
	}
}
