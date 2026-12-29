package useCase

import (
	"context"
	"errors"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventManagerRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/participantRepo"
	repositoryTools "github.com/cybericebox/platform/backend/internal/delivery/repository/tools"
	eventManagerModel "github.com/cybericebox/platform/backend/internal/model/eventManager"
	participantModel "github.com/cybericebox/platform/backend/internal/model/participant"
)

// isEventMember is the audience of «participants» banners: an approved participant or a manager of the event.
func isEventMember(managers *eventManagerRepo.Repository, participants *participantRepo.Repository) func(context.Context, uuid.UUID, uuid.UUID) (bool, error) {
	return func(ctx context.Context, eventID, userID uuid.UUID) (bool, error) {
		_, err := managers.Get(ctx, eventID, userID)
		if err == nil {
			return true, nil
		}
		// The managers' repository says «no such manager» with its own error, not with the database's.
		if !errors.Is(err, eventManagerModel.ErrEventManagerNotFound.Err()) {
			return false, err
		}
		p, err := participants.Get(ctx, eventID, userID)
		if err != nil {
			if repositoryTools.IsObjectNotFoundError(err) {
				return false, nil
			}
			return false, err
		}
		return p.Status == participantModel.StatusApproved, nil
	}
}
