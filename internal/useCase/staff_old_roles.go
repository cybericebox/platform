package useCase

import (
	"context"
	"errors"

	"github.com/gofrs/uuid"

	eventManagerModel "github.com/cybericebox/backend/internal/model/eventManager"
	eventUseCase "github.com/cybericebox/backend/internal/useCase/event"
	eventStaffUseCase "github.com/cybericebox/backend/internal/useCase/eventStaff"
)

// headAppointer gives the creation of an event the appointment of its head by the staff of the event.
func headAppointer(staff *eventStaffUseCase.Staff) eventUseCase.HeadAppointer {
	return func(ctx context.Context, txRepo eventUseCase.IRepository, eventID, actor uuid.UUID, email string) (eventUseCase.AfterCommit, error) {
		repo, ok := txRepo.(eventStaffUseCase.Repository)
		if !ok {
			return nil, errNoTransaction
		}
		return staff.AppointAtCreationIn(ctx, repo, eventID, actor, email)
	}
}

// oldStaffRoles gives the event staff page the model that still decides while AUTHZ_MODE is gate: event_managers, with
// its signal, its lab access and its log entry. The mirror trigger turns its rows into grants. It writes in the transaction
// of the page, so the rules of the page and the write are one transaction.
type oldStaffRoles struct{ events *eventUseCase.EventUseCase }

var errNoTransaction = errors.New("the repository of the staff page is not the one of the event use case")

func (o oldStaffRoles) SetModerator(ctx context.Context, repo eventStaffUseCase.Repository, eventID, userID uuid.UUID, observer bool) (func(context.Context) error, error) {
	tx, ok := repo.(eventUseCase.IRepository)
	if !ok {
		return nil, errNoTransaction
	}
	role := eventManagerModel.RoleManager
	if observer {
		role = eventManagerModel.RoleViewer
	}
	_, after, err := o.events.SetEventManagerIn(ctx, tx, eventID, eventUseCase.SetEventManagerInput{UserID: userID, Role: int16(role)})
	return after, err
}

func (o oldStaffRoles) SetHead(ctx context.Context, repo eventStaffUseCase.Repository, eventID, userID uuid.UUID, keepPrevious bool) ([]uuid.UUID, func(context.Context) error, error) {
	tx, ok := repo.(eventUseCase.IRepository)
	if !ok {
		return nil, nil, errNoTransaction
	}
	return o.events.SetEventHeadIn(ctx, tx, eventID, userID, keepPrevious)
}

func (o oldStaffRoles) RemoveManager(ctx context.Context, repo eventStaffUseCase.Repository, eventID, userID uuid.UUID) (func(context.Context) error, error) {
	tx, ok := repo.(eventUseCase.IRepository)
	if !ok {
		return nil, errNoTransaction
	}
	return o.events.RemoveEventManagerIn(ctx, tx, eventID, userID)
}
