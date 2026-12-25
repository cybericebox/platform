package auth

import (
	"context"
	"errors"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/model"
	authModel "github.com/cybericebox/platform/backend/internal/model/auth"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	secondFactorModel "github.com/cybericebox/platform/backend/internal/model/secondFactor"
)

// AccountRule answers what a person may do to the account of another one (rights.Accounts): the delegation rule, there
// are no ranks of roles.
type AccountRule interface {
	MayManage(ctx context.Context, actorID, userID uuid.UUID) (bool, error)
	MayGiveRole(ctx context.Context, actorID uuid.UUID, key string) (bool, error)
	HoldsSecondFactorRight(ctx context.Context, userID uuid.UUID) (bool, error)
	HoldsFullAccess(ctx context.Context, userID uuid.UUID) (bool, error)
	HoldsAnything(ctx context.Context, userID uuid.UUID) (bool, error)
	OnEverything(ctx context.Context, userID uuid.UUID) (rights.Set, bool, error)
}

// accessError keeps the answer "confirm a second factor" as it is: the client offers to add one.
func accessError(err error) error {
	if errors.Is(err, secondFactorModel.ErrSecondFactorNeeded.Err()) {
		return err
	}
	return model.ErrPlatform.WithError(err).WithMessage("Failed to check the access").Err()
}

// requireManageable refuses a caller who does not hold everything the person holds.
func (u *AuthUseCase) requireManageable(ctx context.Context, actorID, userID uuid.UUID) error {
	if u.accounts == nil {
		return authModel.ErrInsufficientPermission.Err()
	}
	ok, err := u.accounts.MayManage(ctx, actorID, userID)
	if err != nil {
		return accessError(err)
	}
	if !ok {
		return authModel.ErrInsufficientPermission.Err()
	}
	return nil
}

// requireMayGive refuses a caller who may not give (or take away) one of the roles. A plain account asks nothing.
func (u *AuthUseCase) requireMayGive(ctx context.Context, actorID uuid.UUID, roles ...rbac.Role) error {
	for _, role := range roles {
		if role == "" || role == rbac.RoleUser {
			continue
		}
		if u.accounts == nil {
			return authModel.ErrCannotAssignRole.Err()
		}
		ok, err := u.accounts.MayGiveRole(ctx, actorID, string(role))
		if err != nil {
			return accessError(err)
		}
		if !ok {
			return authModel.ErrCannotAssignRole.Err()
		}
	}
	return nil
}

// designatedMayHaveFullAccess: the configured address is given full access while nobody holds it, and keeps the setup
// link and the break-glass while it is one of the holders.
func (u *AuthUseCase) designatedMayHaveFullAccess(ctx context.Context, userID uuid.UUID) (bool, error) {
	held, err := u.fullAccessHeld(ctx)
	if err != nil || !held {
		return !held, err
	}
	if u.accounts == nil || userID == uuid.Nil {
		return false, nil
	}
	ok, err := u.accounts.HoldsFullAccess(ctx, userID)
	if err != nil {
		return false, model.ErrPlatform.WithError(err).WithMessage("Failed to check the access").Err()
	}
	return ok, nil
}

// staffRights reports whether something is given to the person anywhere: an entry code signs in plain participants only.
func (u *AuthUseCase) staffRights(ctx context.Context, userID uuid.UUID) (bool, error) {
	if u.accounts == nil {
		return false, nil
	}
	ok, err := u.accounts.HoldsAnything(ctx, userID)
	if err != nil {
		return false, model.ErrPlatform.WithError(err).WithMessage("Failed to check the access").Err()
	}
	return ok, nil
}
