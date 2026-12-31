package event

import (
	"context"
	"errors"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	repositoryTools "github.com/cybericebox/platform/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/platform/backend/internal/model"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventStandModel "github.com/cybericebox/platform/backend/internal/model/eventStand"
	participantModel "github.com/cybericebox/platform/backend/internal/model/participant"
)

// AsOrganisersTeam lets a holder of both rights of the hidden team on the event go on as a member of the hidden team of the
// organisers: the returned context carries the mark. A person with a participant row of their own, or without the right,
// gets the context back unchanged, so the request is answered as usual; so does an event that cannot have that team.
func (u *EventUseCase) AsOrganisersTeam(ctx context.Context, eventID, userID uuid.UUID) (context.Context, error) {
	// The participant row first: it is what almost every caller of these routes has.
	if _, err := u.participants.Get(ctx, eventID, userID); err == nil {
		return ctx, nil
	} else if !repositoryTools.IsObjectNotFoundError(err) {
		return ctx, model.ErrPlatform.WithError(err).WithMessage("Failed to get event participant").Err()
	}
	return u.markOrganiser(ctx, eventID, userID)
}

// markOrganiser puts the mark of the hidden team on the context of a person who holds both of its rights.
func (u *EventUseCase) markOrganiser(ctx context.Context, eventID, userID uuid.UUID) (context.Context, error) {
	// Both rights: seeing the modules as a participant and solving as the hidden team, from a role of the event or of the
	// platform.
	for _, right := range []rights.Right{rights.EventPreview, rights.EventLabsModteam} {
		allowed, err := rights.Can(ctx, userID, right, rights.Event(eventID))
		if err != nil {
			return ctx, model.ErrPlatform.WithError(err).WithMessage("Failed to check the rights of the hidden team").Err()
		}
		if !allowed {
			return ctx, nil
		}
	}
	teamID, err := u.moderatorsBoardTeam(ctx, eventID)
	if err != nil {
		if errors.Is(err, eventStandModel.ErrStandModeratorsTeamUnavailable.Err()) || errors.Is(err, eventModel.ErrEventNotFound.Err()) {
			return ctx, nil
		}
		return ctx, err
	}
	return participantModel.AsHiddenTeam(ctx, eventID, userID, teamID), nil
}

// organisersRoster is the members of the hidden team of the organisers as its own members see them.
func (u *EventUseCase) organisersRoster(ctx context.Context, eventID, userID, teamID uuid.UUID) ([]TeamRosterMemberView, error) {
	members, err := u.scoreboard.ModeratorsParticipationMembers(ctx, eventID, teamID)
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to list team members").Err()
	}
	out := make([]TeamRosterMemberView, 0, len(members))
	for _, member := range members {
		view := TeamRosterMemberView{DisplayName: member.Name, Role: participantModel.TeamRoleMember, Own: member.UserID == userID}
		if view.Own {
			view.UserID = userID
		}
		out = append(out, view)
	}
	return out, nil
}
