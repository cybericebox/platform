package exercise

import (
	"context"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/model"
)

// Accepting an offer is a second pair of eyes: who decides by the right to manage modules does not accept their own.
// Only the full access of the platform may, as there may be nobody else.

// ownOffer: the person offered it, or writes the module (its author, a co-author or an editor of it).
func (u *ExerciseUseCase) ownOffer(ctx context.Context, actor Actor, exerciseID, proposedBy uuid.UUID) (bool, error) {
	if proposedBy == actor.UserID {
		return true, nil
	}
	writes, err := u.exercises.IsWriter(ctx, exerciseID, actor.UserID)
	if err != nil {
		return false, model.ErrPlatform.WithError(err).WithMessage("Failed to check exercise access").Err()
	}
	return writes, nil
}

// mayAcceptOwn reports whether the person may accept an offer of their own.
func (u *ExerciseUseCase) mayAcceptOwn(ctx context.Context, actor Actor) (bool, error) {
	_, checker := u.checker(ctx)
	if checker == nil {
		return false, nil
	}
	full, err := checker.FullAccess(ctx, actor.UserID)
	if err != nil {
		return false, model.ErrPlatform.WithError(err).WithMessage("Failed to read your rights").Err()
	}
	return full, nil
}

// mayAccept: the person who decides may accept this offer.
func (u *ExerciseUseCase) mayAccept(ctx context.Context, actor Actor, exerciseID, proposedBy uuid.UUID) (bool, error) {
	own, err := u.ownOffer(ctx, actor, exerciseID, proposedBy)
	if err != nil || !own {
		return !own && err == nil, err
	}
	return u.mayAcceptOwn(ctx, actor)
}

// markAcceptable says on every waiting offer whether this person may accept it, so the page draws the button or not.
func (u *ExerciseUseCase) markAcceptable(ctx context.Context, actor Actor, offers []ProposalView) error {
	decides, err := u.can(ctx, actor, rights.ModuleProposalsDecide, rights.All())
	if err != nil || !decides {
		return err
	}
	for i := range offers {
		if offers[i].Status != proposalStatuses[proposalPending] {
			continue
		}
		var proposedBy uuid.UUID
		if offers[i].ProposedBy != nil {
			proposedBy = *offers[i].ProposedBy
		}
		if offers[i].CanAccept, err = u.mayAccept(ctx, actor, offers[i].ExerciseID, proposedBy); err != nil {
			return err
		}
	}
	return nil
}
