package auth

import (
	"context"

	repositoryTools "github.com/cybericebox/platform/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/platform/backend/internal/model"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	userModel "github.com/cybericebox/platform/backend/internal/model/user"
)

// PromoteSuperAdminIfDesignated ensures the configured SuperAdminEmail account,
// if it already exists, holds the super_admin role. No-op when the email is
// unset, the account does not exist yet, or it is already super_admin. Called at
// startup after migrations; the registration path handles the not-yet-registered
// case.
func (u *AuthUseCase) PromoteSuperAdminIfDesignated(ctx context.Context) error {
	if u.cfg.SuperAdminEmail == "" {
		return nil
	}
	user, err := u.users.GetByEmail(ctx, normalizeEmail(u.cfg.SuperAdminEmail))
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return nil
		}
		return model.ErrPlatform.WithError(err).WithMessage("Failed to look up designated super admin").Err()
	}
	// The startup path only repairs existing, fully-registered accounts. A
	// designated email that has not finished registration is promoted by the
	// register path (CompleteRegistration), which sets active + super_admin
	// atomically — promoting an incomplete account here would crown a
	// half-registered (possibly passwordless) user.
	if user.Status != userModel.UserStatusActive {
		return nil
	}
	// An address nobody confirmed proves nothing about its owner: such an account is never crowned by the address alone.
	if !user.EmailConfirmed {
		return nil
	}
	// The address is given full access only while nobody holds it: afterwards access is given by those who have it.
	if held, hErr := u.fullAccessHeld(ctx); hErr != nil || held {
		return hErr
	}
	if err = u.users.SetPlatformRole(ctx, user.ID, rbac.RoleSuperAdmin); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to give full access to the designated account").Err()
	}
	return nil
}

// holderReader answers whether somebody holds full access.
type holderReader interface {
	PermanentFullAccessExists(context.Context) (bool, error)
}

// fullAccessHeld reports whether an account in use holds full access for good.
func (u *AuthUseCase) fullAccessHeld(ctx context.Context) (bool, error) {
	if u.holders == nil {
		return false, nil
	}
	held, err := u.holders.PermanentFullAccessExists(ctx)
	if err != nil {
		return false, model.ErrPlatform.WithError(err).WithMessage("Failed to check who holds full access").Err()
	}
	return held, nil
}
