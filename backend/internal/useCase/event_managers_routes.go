package useCase

import (
	"context"

	"github.com/gofrs/uuid"

	eventManagerModel "github.com/cybericebox/platform/backend/internal/model/eventManager"
	eventUseCase "github.com/cybericebox/platform/backend/internal/useCase/event"
)

// The old routes PUT and DELETE /events/:id/managers/:userID set and remove a moderator or an observer. They answer through the
// staff use case, the one the page of the staff uses, so there is one set of rules: the delegation, nobody changes their own
// roles, the owner is protected, a demotion needs the delete key, the lock of the event staff, an active account, and the old
// model written in the same transaction. These two methods take the place of the ones of the event use case, which the composite
// use case would otherwise promote.

// SetEventManager makes a moderator or an observer.
func (u *UseCase) SetEventManager(ctx context.Context, eventID uuid.UUID, in eventUseCase.SetEventManagerInput) (eventUseCase.EventManagerView, error) {
	role := eventManagerModel.Role(in.Role)
	if role == eventManagerModel.RoleOwner {
		return eventUseCase.EventManagerView{}, eventManagerModel.ErrEventManagerOwnerProtected.Err()
	}
	if role != eventManagerModel.RoleManager && role != eventManagerModel.RoleViewer {
		return eventUseCase.EventManagerView{}, eventManagerModel.ErrEventManagerRoleInvalid.Err()
	}
	if err := u.Staff.SetManager(ctx, eventID, in.UserID, role == eventManagerModel.RoleViewer); err != nil {
		return eventUseCase.EventManagerView{}, err
	}
	managers, err := u.EventUseCase.ListEventManagers(ctx, eventID)
	if err != nil {
		return eventUseCase.EventManagerView{}, err
	}
	for _, m := range managers {
		if m.UserID == in.UserID {
			return m, nil
		}
	}
	return eventUseCase.EventManagerView{UserID: in.UserID, Role: in.Role}, nil
}

// RemoveEventManager removes a moderator or an observer.
func (u *UseCase) RemoveEventManager(ctx context.Context, eventID, userID uuid.UUID) error {
	managers, err := u.EventUseCase.ListEventManagers(ctx, eventID)
	if err != nil {
		return err
	}
	for _, m := range managers {
		if m.UserID != userID {
			continue
		}
		if eventManagerModel.Role(m.Role) == eventManagerModel.RoleOwner {
			return eventManagerModel.ErrEventManagerOwnerProtected.Err()
		}
		return u.Staff.RemoveManagerOf(ctx, eventID, userID)
	}
	return eventManagerModel.ErrEventManagerNotFound.Err()
}
