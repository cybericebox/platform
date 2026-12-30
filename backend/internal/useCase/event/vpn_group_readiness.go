package event

import (
	"context"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventLabGroupRepo"
	repositoryTools "github.com/cybericebox/platform/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/platform/backend/internal/model"
	eventStandModel "github.com/cybericebox/platform/backend/internal/model/eventStand"
	labBindingModel "github.com/cybericebox/platform/backend/internal/model/labBinding"
	"github.com/gofrs/uuid"
	"time"
)

// Only the group's current VPN/network acknowledgement matters here. Challenge
// labs may still be queued or absent; downloading never starts a group.
func (u *EventUseCase) vpnGroupReady(ctx context.Context, eventID, teamID uuid.UUID) (bool, error) {
	group, err := eventLabGroupRepo.New(u.repo).Get(ctx, teamID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return false, nil
		}
		return false, model.ErrPlatform.WithError(err).WithMessage("Failed to read VPN group readiness").Err()
	}
	name, err := labBindingModel.GroupName(eventID, teamID)
	if err != nil {
		return false, err
	}
	return group.EventID == eventID && group.TeamID == teamID && group.Name == name && group.AllowsChildren(time.Now()), nil
}

func (u *EventUseCase) requireReadyVPNGroup(ctx context.Context, eventID, teamID uuid.UUID) error {
	ready, err := u.vpnGroupReady(ctx, eventID, teamID)
	if err != nil {
		return err
	}
	if !ready {
		return eventStandModel.ErrStandNotDeployed.Err()
	}
	return nil
}
