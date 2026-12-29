package mailUseCase

import (
	"context"
	"errors"

	"github.com/gofrs/uuid"
	"github.com/rs/zerolog/log"

	repositoryTools "github.com/cybericebox/platform/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/platform/backend/internal/model"
	eventJournalModel "github.com/cybericebox/platform/backend/internal/model/eventJournal"
	notificationModel "github.com/cybericebox/platform/backend/internal/model/notification"
	dispatchModel "github.com/cybericebox/platform/backend/internal/model/notification/dispatch"
)

// MaxEventResend is how many dispatches one request may send again.
const MaxEventResend = 50

// ErrUnknownFacetField is returned when the Event journal has no facet for the asked field.
var ErrUnknownFacetField = errors.New("unknown facet field")

// eventFacetFields: the fields the Event journal filters by. There is no facet of the Event itself.
var eventFacetFields = map[string]bool{"type": true, "status": true, "channel": true, "result": true, "transport": true}

// Resender queues the failed channels of one dispatch again (the dispatcher).
type Resender interface {
	ResendDispatch(ctx context.Context, dispatchID uuid.UUID) error
}

// SetResender gives the journal the way to send a failed delivery again; the dispatcher is built after this use case.
func (u *MailUseCase) SetResender(r Resender) { u.resender = r }

// EventResendResult is the outcome for one dispatch; Err is nil when it was queued again.
type EventResendResult struct {
	DispatchID uuid.UUID
	Err        error
}

// EventMailJournalFacets counts the Event's dispatches per value of one field under its other filters.
func (u *MailUseCase) EventMailJournalFacets(ctx context.Context, eventID uuid.UUID, field string, f dispatchModel.ListDispatchesFilter) (map[string]int64, error) {
	if !eventFacetFields[field] {
		return nil, ErrUnknownFacetField
	}
	counts, err := u.dispatches.Facet(ctx, field, eventJournalFilter(eventID, f))
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to count the event mail journal").Err()
	}
	// An Event does not know the server-config route: it is the platform's.
	if field == "transport" && counts[dispatchModel.TransportEnv] > 0 {
		counts[dispatchModel.TransportPlatform] += counts[dispatchModel.TransportEnv]
		delete(counts, dispatchModel.TransportEnv)
	}
	return counts, nil
}

// ResendEventMail sends the failed channels of the Event's dispatches again, one result per distinct id. A dispatch of
// another Event is not found; a message that carries a code or a sign-in link, and one without a failed channel, is
// refused. Each one queued is written to the event journal.
func (u *MailUseCase) ResendEventMail(ctx context.Context, eventID, actorID uuid.UUID, ids []uuid.UUID) []EventResendResult {
	out := make([]EventResendResult, 0, len(ids))
	seen := make(map[uuid.UUID]bool, len(ids))
	for _, id := range ids {
		if seen[id] {
			continue
		}
		seen[id] = true
		out = append(out, EventResendResult{DispatchID: id, Err: u.resendOne(ctx, eventID, actorID, id)})
	}
	return out
}

func (u *MailUseCase) resendOne(ctx context.Context, eventID, actorID, id uuid.UUID) error {
	if u.resender == nil {
		return model.ErrPlatform.WithMessage("Resending is not configured").Err()
	}
	info, err := u.dispatches.Get(ctx, id)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return notificationModel.ErrDispatchNotFound.Err()
		}
		return model.ErrPlatform.WithError(err).WithMessage("Failed to load the dispatch").Err()
	}
	if info.ScopeEventID == nil || *info.ScopeEventID != eventID {
		return notificationModel.ErrDispatchNotFound.Err()
	}
	targets, err := u.dispatches.ListTargets(ctx, id)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to load the dispatch targets").Err()
	}
	detail := dispatchModel.DispatchDetail{DispatchInfo: info, Targets: targets}
	if !detail.EventResendable() {
		if info.Status == string(dispatchModel.DispatchStatusDone) {
			for _, target := range targets {
				if target.Status == string(dispatchModel.TargetStatusError) {
					return notificationModel.ErrDispatchNotResendable.Err()
				}
			}
		}
		return notificationModel.ErrDispatchNotFailed.Err()
	}
	if err = u.resender.ResendDispatch(ctx, id); err != nil {
		return err
	}
	u.journalResent(context.WithoutCancel(ctx), eventID, actorID, info)
	return nil
}

// journalResent writes the entry of a queued resend. The message is already queued, so a failure to write is logged.
func (u *MailUseCase) journalResent(ctx context.Context, eventID, actorID uuid.UUID, info dispatchModel.DispatchInfo) {
	id, err := uuid.NewV7()
	if err == nil {
		err = u.journal.Append(ctx, eventJournalModel.Entry{
			ID: id, EventID: eventID, At: u.now().UTC(), ActorID: actorID, Action: eventJournalModel.ActionMailResent,
			ObjectType: eventJournalModel.ObjectMail, ObjectID: info.ID,
		})
	}
	if err != nil {
		log.Warn().Err(err).Stringer("event_id", eventID).Msg("event journal: the entry of a resent message was not written")
	}
}
