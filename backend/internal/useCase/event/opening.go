package event

import (
	"context"
	"errors"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	repositoryTools "github.com/cybericebox/platform/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/platform/backend/internal/model"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventManagerModel "github.com/cybericebox/platform/backend/internal/model/eventManager"
)

// EventOpeningView is what a person of an event that is not available yet is told about its site.
type EventOpeningView struct {
	EventID       uuid.UUID
	AvailableFrom time.Time
	// CreatedAt starts the wait the countdown of the site shows.
	CreatedAt time.Time
	// CanChangeDate: the person may move the date on the event card of the platform.
	CanChangeDate bool
}

// GetEventOpening tells when the site of the tag opens. Only a person who will be let into the management of the event
// is told; for everybody else, a site that is already open and an unknown tag the answer is the same «not found», so
// it never says that an event exists. It grants nothing: the site stays closed to everybody until the date.
func (u *EventUseCase) GetEventOpening(ctx context.Context, tag string, userID uuid.UUID, now time.Time) (EventOpeningView, error) {
	notFound := eventModel.ErrEventNotFound.Err()
	// Every case asks the same things, so the time does not tell a missing event from one that is not to be known.
	_, liveErr := u.events.GetLiveByTag(ctx, tag, now)
	if liveErr != nil && !repositoryTools.IsObjectNotFoundError(liveErr) {
		return EventOpeningView{}, model.ErrPlatform.WithError(liveErr).WithMessage("Failed to resolve event by tag").Err()
	}
	e, pendingErr := u.events.GetPendingByTag(ctx, tag, now)
	if pendingErr != nil && !repositoryTools.IsObjectNotFoundError(pendingErr) {
		return EventOpeningView{}, model.ErrPlatform.WithError(pendingErr).WithMessage("Failed to resolve event by tag").Err()
	}
	err := u.RequireReadEvent(ctx, e.ID, userID)
	if err != nil && !errors.Is(err, eventManagerModel.ErrEventManagementForbidden.Err()) {
		return EventOpeningView{}, err
	}
	if liveErr == nil || pendingErr != nil || err != nil {
		return EventOpeningView{}, notFound
	}
	// The same right the save of the event card asks for.
	change, err := rights.Can(ctx, userID, rights.EventBasicsEdit, rights.Event(e.ID))
	if err != nil {
		return EventOpeningView{}, err
	}
	return EventOpeningView{EventID: e.ID, AvailableFrom: e.AvailableFrom, CreatedAt: e.CreatedAt, CanChangeDate: change}, nil
}
