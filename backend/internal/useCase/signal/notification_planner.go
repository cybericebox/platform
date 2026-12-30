package signalUseCase

import (
	"context"
	"encoding/json"
	"fmt"
	"slices"
	"strings"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/userRepo"
	eventFormModel "github.com/cybericebox/platform/backend/internal/model/eventForm"
	dispatchModel "github.com/cybericebox/platform/backend/internal/model/notification/dispatch"
	inboxModel "github.com/cybericebox/platform/backend/internal/model/notification/inbox"
	notificationTypes "github.com/cybericebox/platform/backend/internal/model/notification/types"
	notificationPayloads "github.com/cybericebox/platform/backend/internal/model/notification/types/payloads"
	signalModel "github.com/cybericebox/platform/backend/internal/model/signal"
	userModel "github.com/cybericebox/platform/backend/internal/model/user"
)

// NotificationDispatcher is deliberately the narrow planner-facing dispatch
// port. Recipient selection and payload assembly happen here; dispatch itself
// remains a generic one-recipient delivery mechanism.
type NotificationDispatcher interface {
	Notify(context.Context, uuid.UUID, notificationTypes.NotificationPayload, ...dispatchModel.NotifyOption) error
}

type notificationSubscriptionQueries interface {
	ListEffectiveEnabledSignalNotificationSubscriptions(context.Context, postgres.ListEffectiveEnabledSignalNotificationSubscriptionsParams) ([]postgres.ListEffectiveEnabledSignalNotificationSubscriptionsRow, error)
	ListEventFormRecipientCandidates(context.Context, uuid.UUID) ([]postgres.ListEventFormRecipientCandidatesRow, error)
	GetUserByID(context.Context, uuid.UUID) (postgres.User, error)
	ListEventRightHolderUserIDs(context.Context, postgres.ListEventRightHolderUserIDsParams) ([]uuid.UUID, error)
}

// managerActivitySignals are Event-wide notices whose in-app copy also goes to
// the organisers who hold the right the notice is about (Activity tab), in
// addition to the participant audience. One who is also a recipient gets one copy.
var managerActivitySignals = map[signalModel.Type]bool{
	signalModel.TypeParticipantEventStartReminder:    true,
	signalModel.TypeParticipantEventFinished:         true,
	signalModel.TypeParticipantEventResultsPublished: true,
}

// NotificationPlanner is the wildcard hook that turns an immutable signal into
// recipient-specific dispatches. It uses the same declarative audience model
// as Event forms, but keeps each channel delivery individual.
type NotificationPlanner struct {
	queries  notificationSubscriptionQueries
	payloads *signalModel.Registry
	dispatch NotificationDispatcher
}

func NewNotificationPlanner(
	queries notificationSubscriptionQueries,
	payloads *signalModel.Registry,
	dispatch NotificationDispatcher,
) *NotificationPlanner {
	return &NotificationPlanner{queries: queries, payloads: payloads, dispatch: dispatch}
}

func (p *NotificationPlanner) Name() string { return "notification-planner" }

func (p *NotificationPlanner) Handle(ctx context.Context, signal signalModel.Signal) error {
	payload, err := p.payloads.Decode(signal.Type, signal.Payload)
	if err != nil {
		return fmt.Errorf("notification planner: decode signal: %w", err)
	}
	routing := payload.Routing()
	if routing.ScopeEventID == uuid.Nil {
		return nil
	}

	recipients, err := recipientsOf(ctx, p.queries, routing, signal.Type)
	if err != nil {
		return err
	}
	subjectRef := inboxSubjectRef(payload)

	for _, recipient := range recipients.order {
		channels := channelsOf(signalModel.Type(signal.Type), routing, recipients.channels[recipient])
		if len(channels) == 0 {
			continue
		}
		user, profileErr := p.queries.GetUserByID(ctx, recipient)
		if profileErr != nil {
			return fmt.Errorf("notification planner: load recipient profile: %w", profileErr)
		}
		ready, available, fillErr := notificationTypes.FillSignalPayload(notificationTypes.NotificationType(signal.Type), signal.Payload, userRepo.ToDomain(user).NotificationProfile())
		if fillErr != nil {
			return fmt.Errorf("notification planner: fill recipient payload: %w", fillErr)
		}
		if !available {
			continue
		}
		if err = p.dispatch.Notify(ctx, recipient, ready,
			dispatchModel.WithDispatchID(uuid.NewV5(signal.ID, "notification-planner/"+recipient.String())),
			dispatchModel.WithOverrideChannels(channels...), dispatchModel.WithEventScope(routing.ScopeEventID),
			dispatchModel.WithInbox(inboxModel.NewMeta(string(signal.Type), recipients.roles[recipient], subjectRef).Raised(signal.OccurredAt))); err != nil {
			return err
		}
	}
	return nil
}

// channelsOf drops what a signal would only repeat to the person. Somebody who has just accepted an invitation sees it
// on the page, so the inbox notice goes only when an organiser added them or accepted for them (the signal then names
// who did it).
func channelsOf(typ signalModel.Type, routing signalModel.Routing, channels []notificationTypes.NotificationChannel) []notificationTypes.NotificationChannel {
	if typ != signalModel.TypeParticipantInvitationAccepted || routing.ActorUserID != nil {
		return channels
	}
	return slices.DeleteFunc(slices.Clone(channels), func(channel notificationTypes.NotificationChannel) bool {
		return channel == notificationTypes.NotificationChannelInApp
	})
}

// noticeRecipients are the people one Event signal reaches: who, by which channels and in which inbox role.
type noticeRecipients struct {
	order    []uuid.UUID
	channels map[uuid.UUID][]notificationTypes.NotificationChannel
	roles    map[uuid.UUID]inboxModel.RecipientRole
}

func recipientsOf(ctx context.Context, q notificationSubscriptionQueries, routing signalModel.Routing, typ signalModel.Type) (noticeRecipients, error) {
	var planned noticeRecipients
	subscriptions, err := q.ListEffectiveEnabledSignalNotificationSubscriptions(ctx, postgres.ListEffectiveEnabledSignalNotificationSubscriptionsParams{
		ScopeEventID: routing.ScopeEventID,
		SignalType:   string(typ),
	})
	if err != nil {
		return planned, fmt.Errorf("notification planner: list subscriptions: %w", err)
	}
	if len(subscriptions) == 0 {
		return planned, nil
	}

	channelsByRecipient := make(map[uuid.UUID][]notificationTypes.NotificationChannel)
	roleByRecipient := make(map[uuid.UUID]inboxModel.RecipientRole)
	recipientOrder := make([]uuid.UUID, 0)
	inAppEnabled := false
	for _, subscription := range subscriptions {
		var audience eventFormModel.Audience
		if err = json.Unmarshal(subscription.Audience, &audience); err != nil {
			return planned, fmt.Errorf("notification planner: decode audience: %w", err)
		}
		if err = audience.Validate(); err != nil {
			return planned, fmt.Errorf("notification planner: invalid audience: %w", err)
		}
		recipients, err := resolveRecipients(ctx, q, routing.ScopeEventID, audience, routing.SubjectUserID)
		if err != nil {
			return planned, err
		}
		channel := notificationTypes.NotificationChannel(subscription.Channel)
		inAppEnabled = inAppEnabled || channel == notificationTypes.NotificationChannelInApp
		for _, recipient := range recipients {
			if _, exists := channelsByRecipient[recipient]; !exists {
				recipientOrder = append(recipientOrder, recipient)
				roleByRecipient[recipient] = audienceRole(audience)
			}
			channelsByRecipient[recipient] = append(channelsByRecipient[recipient], channel)
		}
	}
	if managerActivitySignals[typ] && inAppEnabled {
		managers, err := q.ListEventRightHolderUserIDs(ctx, postgres.ListEventRightHolderUserIDsParams{
			EventID: routing.ScopeEventID, RightKey: string(inboxModel.EventStaffRight(string(typ))),
		})
		if err != nil {
			return planned, fmt.Errorf("notification planner: list event managers: %w", err)
		}
		for _, manager := range managers {
			if _, exists := channelsByRecipient[manager]; exists {
				continue
			}
			recipientOrder = append(recipientOrder, manager)
			roleByRecipient[manager] = inboxModel.RoleManager
			channelsByRecipient[manager] = []notificationTypes.NotificationChannel{notificationTypes.NotificationChannelInApp}
		}
	}
	return noticeRecipients{order: recipientOrder, channels: channelsByRecipient, roles: roleByRecipient}, nil
}

// CountNoticeRecipients is how many people an Event-wide signal would reach now, by the same rules as its delivery.
func CountNoticeRecipients(ctx context.Context, q notificationSubscriptionQueries, eventID uuid.UUID, typ signalModel.Type) (int, error) {
	planned, err := recipientsOf(ctx, q, signalModel.Routing{ScopeEventID: eventID}, typ)
	return len(planned.order), err
}

// audienceRole is the inbox role of an audience's recipients: the signal
// subject is addressed personally, every other audience is Event-wide.
func audienceRole(audience eventFormModel.Audience) inboxModel.RecipientRole {
	if audience.Kind == eventFormModel.AudienceSignalSubject {
		return inboxModel.RoleSubject
	}
	return inboxModel.RoleParticipant
}

// inboxSubjectRef ties the copies of one request together; only signals that
// become requests carry one.
func inboxSubjectRef(payload signalModel.Payload) string {
	if failed, ok := payload.(*signalModel.EventLabFailedPayload); ok {
		return inboxModel.StandRef(failed.ScopeEventID, failed.TeamID)
	}
	if empty, ok := payload.(*signalModel.EventModulesNoneVisiblePayload); ok {
		return inboxModel.ModulesRef(empty.ScopeEventID, empty.PartID)
	}
	return ""
}

func resolveRecipients(ctx context.Context, q notificationSubscriptionQueries, eventID uuid.UUID, audience eventFormModel.Audience, subject *uuid.UUID) ([]uuid.UUID, error) {
	if audience.Kind == eventFormModel.AudienceSignalSubject {
		if subject == nil || *subject == uuid.Nil {
			return nil, nil
		}
		return []uuid.UUID{*subject}, nil
	}
	candidates, err := q.ListEventFormRecipientCandidates(ctx, eventID)
	if err != nil {
		return nil, fmt.Errorf("notification planner: list audience recipients: %w", err)
	}
	users := make([]uuid.UUID, 0, len(candidates))
	for _, candidate := range candidates {
		if notificationAudienceMatches(candidate, audience) {
			users = append(users, candidate.UserID)
		}
	}
	return users, nil
}

func notificationAudienceMatches(candidate postgres.ListEventFormRecipientCandidatesRow, audience eventFormModel.Audience) bool {
	switch audience.Kind {
	case eventFormModel.AudienceAllParticipants:
		return true
	case eventFormModel.AudienceAllCaptains:
		return candidate.TeamRole.Valid && candidate.TeamRole.Int16 == 0
	case eventFormModel.AudienceSelectedUsers:
		return notificationAudienceContains(audience.UserIDs, candidate.UserID)
	case eventFormModel.AudienceSelectedTeams:
		return candidate.TeamID.Valid && notificationAudienceContains(audience.TeamIDs, candidate.TeamID.UUID)
	case eventFormModel.AudienceParticipantsNoTeam:
		return !candidate.TeamID.Valid
	case eventFormModel.AudienceTeamsBelowSize:
		return candidate.TeamID.Valid && audience.BelowSize != nil && candidate.TeamMemberCount < *audience.BelowSize
	default:
		return false
	}
}

func notificationAudienceContains(values []uuid.UUID, target uuid.UUID) bool {
	for _, value := range values {
		if value == target {
			return true
		}
	}
	return false
}

// eventSiteDomain is the domain event sites live under (<tag>.<domain>); set
// at bootstrap. Every participant mail can then link to the event site.
var eventSiteDomain string

// SetEventSiteDomain sets the domain event_url is built on.
func SetEventSiteDomain(domain string) { eventSiteDomain = domain }

// participant.enrolled has no filler on purpose: the action signal published
// with it already notifies the participant, so enrolled never dispatches.
func init() {
	for _, typ := range []signalModel.Type{
		signalModel.TypeEventManagerAssigned,
		signalModel.TypeEventLabFailed,
		signalModel.TypeEventHeadAssigned,
		signalModel.TypeEventHeadRemoved,
		signalModel.TypeEventModulesUnscheduled,
		signalModel.TypeEventModulesNoneVisible,
		signalModel.TypeEventPublicationHeld,
		signalModel.TypeParticipantApprovalRegistrationSubmitted,
		signalModel.TypeParticipantApprovalRegistrationApproved,
		signalModel.TypeParticipantApprovalRegistrationRejected,
		signalModel.TypeParticipantOpenRegistrationCompleted,
		signalModel.TypeParticipantInvitationSent,
		signalModel.TypeParticipantTeamInvitationSent,
		signalModel.TypeParticipantInvitationAccepted,
		signalModel.TypeParticipantInvitationDeclined,
		signalModel.TypeParticipantInvitationRevoked,
		signalModel.TypeParticipantInvitationExpired,
		signalModel.TypeParticipantEventStartReminder,
		signalModel.TypeParticipantEventFinished,
		signalModel.TypeParticipantEventResultsPublished,
		signalModel.TypeParticipantTeamSizeChanged,
		signalModel.TypeParticipantFairPlayDecision,
		signalModel.TypeParticipantFairPlayAnswer,
		signalModel.TypeParticipantRequirementReminder,
		signalModel.TypeParticipantRequirementDeadlineNear,
		signalModel.TypeParticipantRequirementOverdue,
	} {
		notificationTypes.RegisterSignalPayloadFiller(notificationTypes.NotificationType(typ), func(raw json.RawMessage, recipient userModel.NotificationProfile) (notificationTypes.NotificationPayload, error) {
			vars := map[string]any{}
			if err := json.Unmarshal(raw, &vars); err != nil {
				return nil, err
			}
			// event_url is always present (empty when the site is unknown), so a
			// template that links to it never fails on a missing key.
			if url, _ := vars["event_url"].(string); url == "" {
				vars["event_url"] = ""
				if tag, _ := vars["event_tag"].(string); tag != "" && eventSiteDomain != "" {
					vars["event_url"] = "https://" + tag + "." + eventSiteDomain + "/"
				}
			}
			vars["user_id"] = recipient.ID.String()
			vars["user_email"] = recipient.Email
			vars["user_first_name"] = recipient.FirstName
			vars["user_last_name"] = recipient.LastName
			vars["user_picture"] = recipient.Picture
			vars["user_name"] = strings.TrimSpace(recipient.FirstName + " " + recipient.LastName)
			return notificationPayloads.DefaultPayload{
				Type:      notificationTypes.NotificationType(typ),
				Channels:  []notificationTypes.NotificationChannel{notificationTypes.NotificationChannelEmail, notificationTypes.NotificationChannelInApp},
				Variables: vars,
			}, nil
		})
	}
}
