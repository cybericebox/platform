package auth

import (
	"context"
	"errors"
	"time"

	"github.com/rs/zerolog/log"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/temporalCodeRepo"
	repositoryTools "github.com/cybericebox/platform/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/userRepo"
	"github.com/cybericebox/platform/backend/internal/model"
	authModel "github.com/cybericebox/platform/backend/internal/model/auth"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	userModel "github.com/cybericebox/platform/backend/internal/model/user"
	"github.com/cybericebox/platform/backend/pkg/tools"
)

// The first administrator. Nobody is given full access by an address: the operator runs a command on the server
// (daemon admin-link <e-mail>), and the account gets full access only as its set-up is finished by the link the command
// printed. Everything here works only while nobody holds full access; afterwards access is given by those who have it.

// AdminLinkTTL is the life of the link the operator command prints: short, because it is read off a terminal and used at
// once.
const AdminLinkTTL = 30 * time.Minute

var (
	// ErrFullAccessHeld: somebody holds full access already.
	ErrFullAccessHeld = errors.New("somebody holds full access already: they give access to others in the platform panel")
	// ErrAdminLinkAccountExists: the address has an account whose set-up is over; the link is for the first sign-up only.
	ErrAdminLinkAccountExists = errors.New("this address already has an account with a finished set-up; name an address without one")
)

// AdminLink is the link printed for the operator and the moment it stops working.
type AdminLink struct {
	URL       string
	ExpiresAt time.Time
}

// IssueFirstAdminLink makes the account of the address (or takes the one whose set-up is not finished) and returns the
// one-time link that finishes it with full access, living AdminLinkTTL. One such link lives at a time: issuing another
// one, for whatever address, ends it. The link is returned to the caller only; it is never logged, and what is stored is a
// hash of its id.
func (u *AuthUseCase) IssueFirstAdminLink(ctx context.Context, rawEmail string) (AdminLink, error) {
	emailAddr, err := parseEmail(rawEmail)
	if err != nil {
		return AdminLink{}, err
	}
	var link AdminLink
	err = u.whileNobodyHoldsFullAccess(ctx, func(ctx context.Context, repo IRepository) error {
		users := userRepo.New(repo)
		user, dbErr := users.GetByEmail(ctx, emailAddr)
		userID := user.ID
		switch {
		case repositoryTools.IsObjectNotFoundError(dbErr):
			userID = tools.NewUUIDv7()
			if _, cErr := users.Create(ctx, userModel.NewIncompleteUser(userID, emailAddr, time.Now())); cErr != nil {
				return model.ErrPlatform.WithError(cErr).WithMessage("Failed to create user").Err()
			}
		case dbErr != nil:
			return model.ErrPlatform.WithError(dbErr).WithMessage("Failed to get user by email").Err()
		case user.Status != userModel.UserStatusIncomplete:
			return ErrAdminLinkAccountExists
		default:
			// A provider bound to an unclaimed account was bound by whoever got there first (see inviteUser).
			if _, pErr := users.DeleteProviders(ctx, userID); pErr != nil {
				return model.ErrPlatform.WithError(pErr).WithMessage("Failed to reset provider links").Err()
			}
		}
		expiresAt := time.Now().Add(AdminLinkTTL)
		setupToken, tErr := NewSetupTokenStore(repo, u.token).generateFirstAdminToken(ctx, userID, AdminLinkTTL)
		if tErr != nil {
			return tErr
		}
		link = AdminLink{URL: u.setupURL(setupToken, ""), ExpiresAt: expiresAt}
		// The line names the account, never the link.
		log.Info().Str("user_id", userID.String()).Msg("The link of the first administrator was issued")
		return nil
	})
	if err != nil {
		return AdminLink{}, err
	}
	return link, nil
}

// finishFirstAdmin finishes the set-up of the first administrator: the link is spent, the account is written and full
// access is given in one transaction, or nothing happens. When somebody holds full access by now, or the link was spent
// or replaced meanwhile, the link gives nothing.
func (u *AuthUseCase) finishFirstAdmin(ctx context.Context, link setupLink, finish func(context.Context, *userRepo.Repository) (userModel.User, error)) (userModel.User, error) {
	var user userModel.User
	err := u.whileNobodyHoldsFullAccess(ctx, func(ctx context.Context, repo IRepository) error {
		spent, err := temporalCodeRepo.New(repo).Delete(ctx, link.CodeID)
		if err != nil {
			return model.ErrPlatform.WithError(err).WithMessage("Failed to spend the setup link").Err()
		}
		if spent == 0 {
			return authModel.ErrInvalidToken.WithError(errors.New("first administrator: the link was spent or replaced")).Err()
		}
		users := userRepo.New(repo)
		if user, err = finish(ctx, users); err != nil {
			return err
		}
		return setAccountRole(ctx, users, user.ID, rbac.RoleSuperAdmin)
	})
	if errors.Is(err, ErrFullAccessHeld) {
		return userModel.User{}, authModel.ErrInvalidToken.WithError(err).Err()
	}
	if err != nil {
		return userModel.User{}, err
	}
	log.Warn().Str("user_id", user.ID.String()).Msg("The first administrator finished the set-up and holds full access")
	return user, nil
}

// whileNobodyHoldsFullAccess runs change in one transaction that holds the lock of the changes of full access, and only
// when nobody holds it: of two runs at once the second one sees what the first one did.
func (u *AuthUseCase) whileNobodyHoldsFullAccess(ctx context.Context, change func(context.Context, IRepository) error) error {
	if u.factorUnit == nil {
		return model.ErrPlatform.WithMessage("The first administrator needs a database transaction").Err()
	}
	txCtx, repo, unit, err := u.factorUnit.UnitOfWork(ctx)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to begin the change of full access").Err()
	}
	defer func() { _ = unit.Restore() }()
	if err = repo.LockFullAccess(txCtx); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to lock the changes of full access").Err()
	}
	held, err := repo.PermanentFullAccessExists(txCtx)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to check who holds full access").Err()
	}
	if held {
		return ErrFullAccessHeld
	}
	if err = change(txCtx, repo); err != nil {
		return err
	}
	if err = unit.Save(); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to save the change of full access").Err()
	}
	return nil
}
