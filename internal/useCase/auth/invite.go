package auth

import (
	"context"
	"errors"
	"fmt"
	"net/mail"
	"strings"
	"time"

	"github.com/cybericebox/backend/internal/delivery/repository/postgres"
	"github.com/cybericebox/backend/internal/delivery/repository/secondFactorRepo"
	"github.com/cybericebox/backend/internal/delivery/repository/temporalCodeRepo"
	repositoryTools "github.com/cybericebox/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/backend/internal/delivery/repository/userRepo"
	"github.com/cybericebox/backend/internal/model"
	authModel "github.com/cybericebox/backend/internal/model/auth"
	dispatchModel "github.com/cybericebox/backend/internal/model/notification/dispatch"
	notificationPayloads "github.com/cybericebox/backend/internal/model/notification/types/payloads"
	"github.com/cybericebox/backend/internal/model/rbac"
	userModel "github.com/cybericebox/backend/internal/model/user"
	"github.com/cybericebox/backend/pkg/tools"
)

// InviteUser invites an email under a role (account-first). The created/updated
// account is email-confirmed (authorized by an admin); the invitee finishes via
// the normal setup link. Requires users.invite and authority to assign the role.
func (u *AuthUseCase) InviteUser(ctx context.Context, emailAddr string, role rbac.Role, firstName, lastName string) error {
	return u.invite(ctx, emailAddr, role, firstName, lastName, false)
}

// invite is InviteUser; with keepRoles the invitation is only sent again and what the account was given stays as it is.
func (u *AuthUseCase) invite(ctx context.Context, emailAddr string, role rbac.Role, firstName, lastName string, keepRoles bool) error {
	if u.delivery == nil || u.delivery.unit == nil {
		return u.inviteUser(ctx, emailAddr, role, firstName, lastName, keepRoles)
	}
	// Authorize before opening a transaction; every write including the invitation command shares it.
	if err := u.assertCanInvite(ctx, role); err != nil {
		return err
	}
	if tx, ok := postgres.TransactionFromContext(ctx); ok {
		return u.inviteWithRepository(ctx, postgres.New(tx), emailAddr, role, firstName, lastName, keepRoles)
	}
	txCtx, repo, unit, err := u.delivery.unit.UnitOfWork(ctx)
	if err != nil {
		return err
	}
	defer unit.Restore()
	if err := u.inviteWithRepository(txCtx, repo, emailAddr, role, firstName, lastName, keepRoles); err != nil {
		return err
	}
	return unit.Save()
}

func (u *AuthUseCase) inviteWithRepository(ctx context.Context, repo IRepository, emailAddr string, role rbac.Role, firstName, lastName string, keepRoles bool) error {
	bound := &AuthUseCase{accounts: u.accounts, users: userRepo.New(repo), codes: temporalCodeRepo.New(repo), factors: secondFactorRepo.New(repo), token: u.token, notifier: u.notifier, cfg: u.cfg, limits: u.limits, setupTokens: NewSetupTokenStore(repo, u.token)}
	return bound.inviteUser(ctx, emailAddr, role, firstName, lastName, keepRoles)
}

func (u *AuthUseCase) inviteUser(ctx context.Context, emailAddr string, role rbac.Role, firstName, lastName string, keepRoles bool) error {
	if err := u.assertCanInvite(ctx, role); err != nil {
		return err
	}
	if err := userModel.ValidName(firstName, lastName); err != nil {
		return err
	}

	emailAddr, err := parseEmail(emailAddr)
	if err != nil {
		return err
	}
	user, dbErr := u.users.GetByEmail(ctx, emailAddr)
	if dbErr != nil && !repositoryTools.IsObjectNotFoundError(dbErr) {
		return model.ErrPlatform.WithError(dbErr).WithMessage("Failed to get user by email").Err()
	}

	userID := user.ID
	switch {
	case repositoryTools.IsObjectNotFoundError(dbErr):
		userID = tools.NewUUIDv7()
		// The column takes only the roles it knew; any other is given as a grant after the account is there.
		column := role
		if !rbac.ValidRole(string(role)) {
			column = rbac.RoleUser
		}
		if _, err := u.users.Create(ctx, userModel.NewInvitedUser(userID, emailAddr, firstName, lastName, column, time.Now())); err != nil {
			return model.ErrPlatform.WithError(err).WithMessage("Failed to create user").Err()
		}
		if column != role {
			if err := u.users.SetPlatformRole(ctx, userID, role); err != nil {
				return model.ErrPlatform.WithError(err).WithMessage("Failed to set the role of the user").Err()
			}
		}
	case user.Status == userModel.UserStatusIncomplete:
		// Incomplete account exists — re-invite: update role, re-send link.
		// A provider bound while the account was still unclaimed was bound by
		// whoever got there first, not by the invitee: drop it, so the invited
		// role (possibly admin) can only be claimed through the invitation link.
		if _, err := u.users.DeleteProviders(ctx, userID); err != nil {
			return model.ErrPlatform.WithError(err).WithMessage("Failed to reset provider links").Err()
		}
		if err := u.mutateUser(ctx, userID, func(user *userModel.User) error {
			// A re-invitation rewrites the role of the existing account: the caller must manage that account too, so
			// an admin cannot turn an invited admin or viewer into a user this way.
			caller, ok := rbac.CurrentUserSessionFromContext(ctx)
			if !ok {
				return authModel.ErrCannotAssignRole.Err()
			}
			if err := u.requireManageable(ctx, caller.UserID, user.ID); err != nil {
				if errors.Is(err, authModel.ErrInsufficientPermission.Err()) {
					return authModel.ErrCannotAssignRole.Err()
				}
				return err
			}
			if !keepRoles && user.Role != role {
				return u.requireMayGive(ctx, caller.UserID, user.Role, role)
			}
			return nil
		}); err != nil {
			return err
		}
		if !keepRoles {
			if err := u.users.SetPlatformRole(ctx, userID, role); err != nil {
				return model.ErrPlatform.WithError(err).WithMessage("Failed to set the role of the user").Err()
			}
		}
	default:
		// active, blocked, or any other status — cannot invite over it.
		return userModel.ErrUserExists.WithError(errors.New("invite: account already exists in a non-incomplete status")).Err()
	}

	// A new invitation link replaces the previous one of the account.
	setupToken, err := u.setupTokens.GenerateProvenSetupToken(ctx, userID, 0)
	if err != nil {
		return err
	}

	override := userModel.User{ID: userID, Email: emailAddr, FirstName: firstName}
	if err = u.notifier.Notify(ctx, userID, notificationPayloads.UserInvitationPayload{
		InviteURL: u.cfg.Hosts.IDURL(fmt.Sprintf("/setup/?token=%s", setupToken)),
	}, dispatchModel.WithRecipient(override)); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to send invitation email").Err()
	}
	// A (re)sent link restarts the 30-day clock of the unconfirmed account.
	if _, err = u.users.MarkInvitationSent(ctx, userID, time.Now()); err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to record invitation delivery").Err()
	}
	return nil
}

// InviteUsers bulk-invites under one role; validates authority once, dedups, and
// collects a per-email outcome so one bad address does not abort the batch.
func (u *AuthUseCase) InviteUsers(ctx context.Context, role rbac.Role, emails []string) ([]InviteResult, error) {
	if err := u.assertCanInvite(ctx, role); err != nil {
		return nil, err
	}
	results := make([]InviteResult, 0, len(emails))
	seen := make(map[string]struct{}, len(emails))
	for _, emailAddr := range emails {
		if _, dup := seen[emailAddr]; dup {
			continue
		}
		seen[emailAddr] = struct{}{}
		results = append(results, InviteResult{Email: emailAddr, Err: u.InviteUser(ctx, emailAddr, role, "", "")})
	}
	return results, nil
}

// assertCanInvite checks role validity and the subset rule for the role being
// granted (the users.invite permission itself is enforced on the route).
func (u *AuthUseCase) assertCanInvite(ctx context.Context, role rbac.Role) error {
	if err := u.knownRole(ctx, role); err != nil {
		return err
	}
	caller, ok := rbac.CurrentUserSessionFromContext(ctx)
	if !ok {
		return authModel.ErrAuthInvalidSession.Err()
	}
	// An invitation creates the account at that role: giving it like any other.
	return u.requireMayGive(ctx, caller.UserID, role)
}

// knownRole refuses a key no account can be given.
func (u *AuthUseCase) knownRole(ctx context.Context, role rbac.Role) error {
	if rbac.ValidRole(string(role)) {
		return nil
	}
	ok, err := u.users.AccountRoleExists(ctx, string(role))
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to read the role").Err()
	}
	if !ok {
		return authModel.ErrInvalidRole.Err()
	}
	return nil
}

// Platform invitation outcome codes: the client shows its own text for each.
const (
	InviteCodeEmailInvalid  = "email_invalid"
	InviteCodeRoleInvalid   = "role_invalid"
	InviteCodeRoleForbidden = "role_forbidden"
	InviteCodeUserExists    = "user_exists"
	InviteCodeFailed        = "failed"
)

// maxInviteEntries bounds one platform invitation batch.
const maxInviteEntries = 200

// InviteEntry is one invitation line (dialog chip or CSV row). An empty Role
// means the default user role.
type InviteEntry struct {
	Email     string
	FirstName string
	LastName  string
	Role      rbac.Role
}

// InviteEntryResult: Code is empty on success.
type InviteEntryResult struct {
	Email string
	Role  rbac.Role
	Code  string
}

// InviteEntries invites each line under its own role. Every line is checked
// on its own (address, role, the caller's authority to grant it), so one bad
// line does not stop the rest. Addresses repeat-free, case-insensitively.
func (u *AuthUseCase) InviteEntries(ctx context.Context, entries []InviteEntry) ([]InviteEntryResult, error) {
	caller, ok := rbac.CurrentUserSessionFromContext(ctx)
	if !ok {
		return nil, authModel.ErrAuthInvalidSession.Err()
	}
	if len(entries) == 0 || len(entries) > maxInviteEntries {
		return nil, authModel.ErrInviteBatchSize.Err()
	}
	results := make([]InviteEntryResult, 0, len(entries))
	seen := make(map[string]struct{}, len(entries))
	for _, entry := range entries {
		emailAddr := normalizeEmail(entry.Email)
		if _, dup := seen[emailAddr]; dup {
			continue
		}
		seen[emailAddr] = struct{}{}
		role := entry.Role
		if role == "" {
			role = rbac.RoleUser
		}
		result := InviteEntryResult{Email: emailAddr, Role: role}
		address, parseErr := mail.ParseAddress(emailAddr)
		switch {
		case parseErr != nil || address.Address != emailAddr || len(emailAddr) > 254:
			result.Code = InviteCodeEmailInvalid
		case u.knownRole(ctx, role) != nil:
			result.Code = InviteCodeRoleInvalid
		case u.requireMayGive(ctx, caller.UserID, role) != nil:
			result.Code = InviteCodeRoleForbidden
		default:
			if err := u.InviteUser(ctx, emailAddr, role, strings.TrimSpace(entry.FirstName), strings.TrimSpace(entry.LastName)); err != nil {
				result.Code = InviteCodeFailed
				if errors.Is(err, userModel.ErrUserExists.Err()) {
					result.Code = InviteCodeUserExists
				}
			}
		}
		results = append(results, result)
	}
	return results, nil
}
