package access

import (
	"context"
	"errors"
	"slices"
	"strings"
	"time"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/rightsRepo"
	accessRoleModel "github.com/cybericebox/platform/backend/internal/model/accessRole"
	secondFactorModel "github.com/cybericebox/platform/backend/internal/model/secondFactor"
	userModel "github.com/cybericebox/platform/backend/internal/model/user"
)

// Access to a catalog module is given by its author alone: the holder of module_owner. Full access does not give it;
// it only names a new author for a module that is left without one. A module of an event has no author: the roles of
// its event govern it.

// requireAuthor refuses a change of the grants of a catalog module by anyone but its author.
func (u *Roles) requireAuthor(ctx context.Context, repo Repository, actor uuid.UUID, o Object) error {
	if o.ModuleID == uuid.Nil {
		return nil
	}
	ownerEvent, err := rightsRepo.New(repo).ModuleOwner(ctx, o.ModuleID)
	if err != nil {
		return platformErr(err, "Failed to read the owner of the module")
	}
	if ownerEvent != uuid.Nil {
		return nil
	}
	author, err := repo.IsModuleAuthor(ctx, postgres.IsModuleAuthorParams{ModuleID: o.ModuleID, UserID: actor})
	if err != nil {
		return platformErr(err, "Failed to read the author of the module")
	}
	if !author {
		return accessRoleModel.ErrNotAllowed.Err()
	}
	return nil
}

// attachedEvents counts, for every grant on a module, the events in which its holder has connected the module.
func (u *Roles) attachedEvents(ctx context.Context, o Object) (map[uuid.UUID]int, error) {
	if o.ModuleID == uuid.Nil {
		return nil, nil
	}
	rows, err := u.repo.CountModuleEventsBySubject(ctx, o.ModuleID)
	if err != nil {
		return nil, platformErr(err, "Failed to count the events of the module")
	}
	out := make(map[uuid.UUID]int, len(rows))
	for _, r := range rows {
		out[r.ID] = int(r.Events)
	}
	return out, nil
}

// GrantPatch changes a grant on a module: the role (empty: unchanged) and, with SetExpiry, the end (nil: none).
type GrantPatch struct {
	Role      string
	SetExpiry bool
	ExpiresAt *time.Time
}

// UpdateModuleGrant changes the role or the end of a grant on a module and returns the id of the grant as it is now:
// another role is another grant.
func (u *Roles) UpdateModuleGrant(ctx context.Context, moduleID, grantID uuid.UUID, in GrantPatch) (uuid.UUID, error) {
	actor, err := actorID(ctx)
	if err != nil {
		return uuid.Nil, err
	}
	if in.SetExpiry && in.ExpiresAt != nil && !in.ExpiresAt.After(u.now()) {
		return uuid.Nil, accessRoleModel.ErrExpiryInvalid.Err()
	}
	o := Object{ModuleID: moduleID}
	txCtx, repo, unit, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return uuid.Nil, err
	}
	defer func() { _ = unit.Restore() }()
	on, err := u.target(txCtx, repo, o)
	if err != nil {
		return uuid.Nil, err
	}
	if err = u.require(txCtx, repo, actor, rights.ModuleAccessGrant, on); err != nil {
		return uuid.Nil, err
	}
	if err = u.requireAuthor(txCtx, repo, actor, o); err != nil {
		return uuid.Nil, err
	}
	rows, err := repo.ListAccessGrantsOn(txCtx, postgres.ListAccessGrantsOnParams{ModuleID: nullable(moduleID)})
	if err != nil {
		return uuid.Nil, platformErr(err, "Failed to read the grant")
	}
	i := slices.IndexFunc(rows, func(r postgres.ListAccessGrantsOnRow) bool { return r.ID == grantID })
	if i < 0 {
		return uuid.Nil, accessRoleModel.ErrGrantNotFound.Err()
	}
	grant := rows[i]
	// The owner row is not changed here, and neither is a role the author does not give (it can be taken back).
	if !moduleDialogRole(grant.RoleKey) {
		return uuid.Nil, accessRoleModel.ErrRoleNotForObject.Err()
	}
	old, err := u.loadRole(txCtx, repo, grant.RoleKey)
	if err != nil {
		return uuid.Nil, err
	}
	role := old
	if in.Role != "" && in.Role != old.Key {
		if role, err = u.loadRole(txCtx, repo, in.Role); err != nil {
			return uuid.Nil, err
		}
		if err = roleFits(role, o); err != nil {
			return uuid.Nil, err
		}
	}
	if err = u.ownRights(txCtx, repo, actor, grant.SubjectType, grant.SubjectID); err != nil {
		return uuid.Nil, err
	}
	for _, r := range []Role{old, role} {
		if err = u.requireHolds(txCtx, repo, actor, r.held(), on); err != nil {
			return uuid.Nil, err
		}
	}
	if err = confirmModuleGrant(txCtx, Object{ModuleID: moduleID}, old, role); err != nil {
		return uuid.Nil, err
	}
	expires := grant.ExpiresAt
	if in.SetExpiry {
		expires = pgtype.Timestamptz{}
		if in.ExpiresAt != nil {
			expires = pgtype.Timestamptz{Time: *in.ExpiresAt, Valid: true}
		}
	}
	if role.Key != old.Key {
		if err = u.remove(txCtx, repo, o, grantID); err != nil {
			return uuid.Nil, err
		}
	}
	id, err := repo.UpsertModuleGrant(txCtx, postgres.UpsertModuleGrantParams{ModuleID: moduleID, SubjectType: grant.SubjectType,
		SubjectID: grant.SubjectID, RoleKey: role.Key, GrantedBy: actor, ExpiresAt: expires, Reason: grant.Reason})
	if err != nil {
		return uuid.Nil, platformErr(err, "Failed to store the grant")
	}
	reason := "role: " + old.Key + " -> " + role.Key + "; end: " + endText(grant.ExpiresAt) + " -> " + endText(expires)
	if err = u.logGrant(txCtx, repo, actor, "update", o, grant.SubjectType, grant.SubjectID, role.Key, reason); err != nil {
		return uuid.Nil, err
	}
	if err = unit.Save(); err != nil {
		return uuid.Nil, platformErr(err, "Failed to save the change")
	}
	return id, nil
}

// SetModuleAuthor names the author of a catalog module by the address of their account. The author hands the module
// over; full access does it only for a module whose author has no account in use any more.
func (u *Roles) SetModuleAuthor(ctx context.Context, moduleID uuid.UUID, email string, userID uuid.UUID) error {
	actor, err := actorID(ctx)
	if err != nil {
		return err
	}
	o := Object{ModuleID: moduleID}
	txCtx, repo, unit, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = unit.Restore() }()
	on, err := u.target(txCtx, repo, o)
	if err != nil {
		return err
	}
	if err = u.require(txCtx, repo, actor, rights.ModuleOwnerReplace, on); err != nil {
		return err
	}
	ownerEvent, err := rightsRepo.New(repo).ModuleOwner(txCtx, moduleID)
	if err != nil {
		return platformErr(err, "Failed to read the owner of the module")
	}
	if ownerEvent != uuid.Nil {
		return accessRoleModel.ErrRoleNotForObject.Err()
	}
	rows, err := repo.ListAccessGrantsOn(txCtx, postgres.ListAccessGrantsOnParams{ModuleID: nullable(moduleID)})
	if err != nil {
		return platformErr(err, "Failed to read the grants")
	}
	owners := slices.DeleteFunc(slices.Clone(rows), func(r postgres.ListAccessGrantsOnRow) bool {
		return r.RoleKey != rights.RoleModuleOwner
	})
	held := false
	for _, owner := range owners {
		if owner.SubjectID == actor {
			held = true
		}
	}
	if !held {
		for _, owner := range owners {
			_, err = repo.AccessActiveUser(txCtx, owner.SubjectID)
			switch {
			case err == nil:
				return accessRoleModel.ErrNotAllowed.Err()
			case !errors.Is(err, pgx.ErrNoRows):
				return platformErr(err, "Failed to read the author of the module")
			}
		}
	}
	// A chosen account is taken by its address, so the rules are the same as for a typed one.
	if !userID.IsNil() {
		user, userErr := repo.GetUserByID(txCtx, userID)
		if errors.Is(userErr, pgx.ErrNoRows) {
			return userModel.ErrUserNotFound.Err()
		}
		if userErr != nil {
			return platformErr(userErr, "Failed to read the chosen account")
		}
		email = user.Email
	}
	account, err := accountByEmail(txCtx, repo, GrantInput{SubjectType: subjectUser, Email: strings.TrimSpace(email)})
	if err != nil {
		return err
	}
	for _, owner := range owners {
		if owner.SubjectID == account {
			return nil
		}
		if err = u.remove(txCtx, repo, o, owner.ID); err != nil {
			return err
		}
		if err = u.logGrant(txCtx, repo, actor, "revoke", o, subjectUser, owner.SubjectID, rights.RoleModuleOwner, "author replaced"); err != nil {
			return err
		}
	}
	if _, err = repo.UpsertModuleGrant(txCtx, postgres.UpsertModuleGrantParams{ModuleID: moduleID, SubjectType: subjectUser,
		SubjectID: account, RoleKey: rights.RoleModuleOwner, GrantedBy: actor}); err != nil {
		return platformErr(err, "Failed to store the grant")
	}
	if err = u.logGrant(txCtx, repo, actor, "grant", o, subjectUser, account, rights.RoleModuleOwner, "author named"); err != nil {
		return err
	}
	if err = unit.Save(); err != nil {
		return platformErr(err, "Failed to save the change")
	}
	return nil
}

// viewAndUse is what a role on a module may hold without asking a confirmation when it is given or taken: seeing the
// module and putting it into an event.
var viewAndUse = rights.NewSet(rights.ModuleList, rights.ModuleOpenParticipant, rights.ModuleOpenFull, rights.ModuleUse)

// confirmModuleGrant asks a fresh confirmation when one of the roles given or taken on a module does more than that:
// changes it, shows its flags, carries it out or hands it on. Other objects are confirmed by their route.
func confirmModuleGrant(ctx context.Context, o Object, roles ...Role) error {
	if o.ModuleID == uuid.Nil {
		return nil
	}
	for _, role := range roles {
		if len(viewAndUse.Missing(role.held())) > 0 {
			return secondFactorModel.RequireConfirmation(ctx)
		}
	}
	return nil
}
