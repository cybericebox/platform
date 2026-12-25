// Package broadcastModel is the domain of custom broadcasts: one message an
// admin or an Event manager authors and sends to a chosen audience.
package broadcastModel

import (
	"encoding/json"
	"slices"
	"strings"
	"time"

	"github.com/gofrs/uuid"

	notificationModel "github.com/cybericebox/platform/backend/internal/model/notification"
	notificationTypes "github.com/cybericebox/platform/backend/internal/model/notification/types"
)

// Status is the lifecycle of a broadcast.
type Status string

const (
	StatusSending Status = "sending"
	StatusDone    Status = "done"
	StatusFailed  Status = "failed"
	// StatusCanceled means an admin stopped the sender; recipients already queued are still delivered.
	StatusCanceled Status = "canceled"
)

// AudienceKind selects who receives a broadcast.
type AudienceKind string

const (
	// Platform scope.
	KindAll AudienceKind = "all"
	// KindRoles is read in stored broadcasts only; new ones use KindFilter.
	KindRoles AudienceKind = "roles"
	KindUsers AudienceKind = "users"
	// KindFilter narrows the platform's accounts by the fields of the audience.
	KindFilter AudienceKind = "filter"
	// Event scope.
	KindAllParticipants AudienceKind = "all_participants"
	KindApproved        AudienceKind = "approved"
	KindPending         AudienceKind = "pending"
	KindCaptains        AudienceKind = "captains"
	KindTeams           AudienceKind = "teams"
	KindParticipants    AudienceKind = "participants"
	KindStaff           AudienceKind = "staff"
)

// MaxSelected bounds a hand-picked audience (users, teams, participants).
const MaxSelected = 1000

// EventPart is who of the named events a filter takes.
type EventPart string

const (
	// PartParticipants are the approved participants of the events.
	PartParticipants EventPart = "participants"
	// PartStaff are those who hold a role at the events.
	PartStaff    EventPart = "staff"
	PartEveryone EventPart = "everyone"
)

// RoleNone stands in a filter for the accounts that hold no role on everything.
const RoleNone = "user"

// MaxActiveDays bounds the "seen lately" window of a filter.
const MaxActiveDays = 365

// FieldFilter names the field of a refusal that is about the whole filter.
const FieldFilter = "Audience"

// MaxTextLen bounds the subject and the in-app title.
const MaxTextLen = 200

// Audience is the audience definition stored with a broadcast.
type Audience struct {
	Kind    AudienceKind `json:"kind"`
	Roles   []string     `json:"roles,omitempty"`
	UserIDs []uuid.UUID  `json:"user_ids,omitempty"`
	TeamIDs []uuid.UUID  `json:"team_ids,omitempty"`
	// The fields of a filter: they narrow together, the values of one field widen it, an empty field does nothing.
	EventIDs   []uuid.UUID `json:"event_ids,omitempty"`
	EventPart  EventPart   `json:"event_part,omitempty"`
	GroupIDs   []uuid.UUID `json:"group_ids,omitempty"`
	ActiveDays int         `json:"active_days,omitempty"`
}

// AudienceNames are the names of what an audience points at, each list in the order of its IDs; a name is empty for
// what is gone, and for RoleNone.
type AudienceNames struct {
	Events []string
	Groups []string
	Roles  []string
}

// validateFilter checks the shape of a filter; that what it names exists is for the use case.
func (a Audience) validateFilter() error {
	refuse := func(field, msg string) error {
		return notificationModel.ErrBroadcastInvalid.WithMessage(msg).WithPublicContext("field", field).Err()
	}
	switch {
	case len(a.EventIDs) == 0 && len(a.Roles) == 0 && len(a.GroupIDs) == 0 && a.ActiveDays == 0:
		return refuse(FieldFilter, "Set at least one filter")
	case len(a.EventIDs) > MaxSelected:
		return refuse("EventIDs", "Too many events")
	case len(a.GroupIDs) > MaxSelected:
		return refuse("GroupIDs", "Too many groups")
	case len(a.Roles) > MaxSelected:
		return refuse("Roles", "Too many roles")
	case len(a.EventIDs) > 0 && a.EventPart != PartParticipants && a.EventPart != PartStaff && a.EventPart != PartEveryone:
		return refuse("EventPart", "Choose who of the events to write to")
	case a.ActiveDays < 0 || a.ActiveDays > MaxActiveDays:
		return refuse("ActiveDays", "The days of activity are from 0 to 365")
	}
	return nil
}

// Validate checks the audience against the scope it is sent in.
func (a Audience) Validate(eventScoped bool) error {
	invalid := func(msg string) error { return notificationModel.ErrBroadcastInvalid.WithMessage(msg).Err() }
	if eventScoped {
		switch a.Kind {
		case KindAllParticipants, KindApproved, KindPending, KindCaptains, KindStaff:
		case KindTeams:
			if len(a.TeamIDs) == 0 || len(a.TeamIDs) > MaxSelected {
				return invalid("Select at least one team")
			}
		case KindParticipants:
			if len(a.UserIDs) == 0 || len(a.UserIDs) > MaxSelected {
				return invalid("Select at least one participant")
			}
		default:
			return invalid("Unknown audience for an Event broadcast")
		}
		return nil
	}
	switch a.Kind {
	case KindAll:
	case KindFilter:
		return a.validateFilter()
	case KindRoles:
		// Stored broadcasts keep it; a new one says the same with a filter.
		return invalid("The audience by roles is replaced by the filter")
	case KindUsers:
		if len(a.UserIDs) == 0 || len(a.UserIDs) > MaxSelected {
			return invalid("Select at least one user")
		}
	default:
		return invalid("Unknown audience for a platform broadcast")
	}
	return nil
}

// Content is the authored message. The email part is a block array like a
// template body; the in-app part is a title, an HTML body and one link.
type Content struct {
	Channels     []notificationTypes.NotificationChannel
	Subject      string
	Preheader    string
	EmailBody    json.RawMessage
	EmailStyling json.RawMessage
	InAppTitle   string
	InAppBody    string
	InAppLink    string
}

// Validate checks that every chosen channel has its content and that the
// variables used are the ones a broadcast provides.
func (c Content) Validate() error {
	invalid := func(msg string) error { return notificationModel.ErrBroadcastInvalid.WithMessage(msg).Err() }
	if len(c.Channels) == 0 {
		return invalid("Select at least one channel")
	}
	seen := map[notificationTypes.NotificationChannel]bool{}
	for _, ch := range c.Channels {
		if !notificationTypes.Supports(notificationTypes.NotificationTypeBroadcast, ch) || seen[ch] {
			return invalid("Unsupported channel")
		}
		seen[ch] = true
	}
	if seen[notificationTypes.NotificationChannelEmail] {
		if strings.TrimSpace(c.Subject) == "" || len([]rune(c.Subject)) > MaxTextLen {
			return invalid("Email subject is required")
		}
		var blocks []json.RawMessage
		if err := json.Unmarshal(c.EmailBody, &blocks); err != nil || len(blocks) == 0 {
			return invalid("Email body is required")
		}
		if err := notificationTypes.ValidateEmailBodyVariables(notificationTypes.NotificationTypeBroadcast, c.EmailBody); err != nil {
			return invalid(err.Error())
		}
		if err := notificationTypes.ValidateTemplateVariables(notificationTypes.NotificationTypeBroadcast, notificationTypes.NotificationChannelEmail, c.Subject, c.Preheader); err != nil {
			return invalid(err.Error())
		}
	}
	if seen[notificationTypes.NotificationChannelInApp] {
		if strings.TrimSpace(c.InAppTitle) == "" || len([]rune(c.InAppTitle)) > MaxTextLen {
			return invalid("In-app title is required")
		}
		if err := notificationTypes.ValidateTemplateVariables(notificationTypes.NotificationTypeBroadcast, notificationTypes.NotificationChannelInApp, c.InAppTitle, c.InAppBody, c.InAppLink); err != nil {
			return invalid(err.Error())
		}
	}
	return nil
}

// HasChannel reports whether the broadcast goes out on ch.
func (c Content) HasChannel(ch notificationTypes.NotificationChannel) bool {
	return slices.Contains(c.Channels, ch)
}

// Broadcast is a stored broadcast with its delivery counters.
type Broadcast struct {
	ID            uuid.UUID
	ScopeEventID  *uuid.UUID
	EventName     string
	CreatedBy     *uuid.UUID
	CreatedByName string
	Content       Content
	Audience      Audience
	// AudienceNames is filled for what is shown.
	AudienceNames  AudienceNames
	RecipientCount int32
	SentCount      int64
	FailedCount    int64
	// SkippedCount: recipients whose message was deliberately not sent (a reserved domain); not part of SentCount.
	SkippedCount int64
	Status       Status
	CreatedAt    time.Time
	FinishedAt   *time.Time
}

// Recipient is one resolved audience member.
type Recipient struct {
	ID        uuid.UUID
	Email     string
	FirstName string
	LastName  string
}

// Delivery is one recipient's outcome on one channel.
type Delivery struct {
	DispatchID      uuid.UUID
	RecipientUserID uuid.UUID
	RecipientEmail  string
	DispatchStatus  string
	Channel         string
	TargetStatus    string
	Error           string
}

// ListFilter is the history query. Scope is "" (every scope), "platform" or an
// Event id.
type ListFilter struct {
	Scope  string
	Cursor string
	Limit  int32
	// The page-number mode: Search looks in the subject, the in-app title and the event name, Statuses keeps any of
	// them (empty: all), SortBy is subject, status, recipients or created ("": newest first), SortDir asc or desc.
	Search          string
	Statuses        []string
	SortBy, SortDir string
	Offset          int32
}

// Delivery status filters of a broadcast's recipient list.
const (
	DeliveryError   = "error"
	DeliveryDone    = "done"
	DeliveryWaiting = "waiting"
)

// ValidDeliveryStatus reports whether s is a delivery filter value ("" is no filter).
func ValidDeliveryStatus(s string) bool {
	switch s {
	case "", DeliveryError, DeliveryDone, DeliveryWaiting:
		return true
	}
	return false
}
