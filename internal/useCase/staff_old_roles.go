package useCase

import (
	"context"

	"github.com/gofrs/uuid"

	eventManagerModel "github.com/cybericebox/backend/internal/model/eventManager"
	eventUseCase "github.com/cybericebox/backend/internal/useCase/event"
)

// oldStaffRoles gives the event staff page the model that still decides while AUTHZ_MODE is gate: event_managers, with
// its signal, its lab access and its log entry. The mirror trigger turns its rows into grants.
type oldStaffRoles struct{ events *eventUseCase.EventUseCase }

func (o oldStaffRoles) SetModerator(ctx context.Context, eventID, userID uuid.UUID, observer bool) error {
	role := eventManagerModel.RoleManager
	if observer {
		role = eventManagerModel.RoleViewer
	}
	_, err := o.events.SetEventManager(ctx, eventID, eventUseCase.SetEventManagerInput{UserID: userID, Role: int16(role)})
	return err
}

func (o oldStaffRoles) RemoveManager(ctx context.Context, eventID, userID uuid.UUID) error {
	return o.events.RemoveEventManager(ctx, eventID, userID)
}
