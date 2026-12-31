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

// Access to a catalog module is given by its author: the holder of module_owner. Beside «Editor» the author may add
// «May give access» (module_share): that person gives and takes the three levels of the dialog, never beyond their own
// end, and touches neither the author nor another who may give access. Full access gives nothing; it only names a new
// author for a module that is left without one. An archived module is read only. A module of an event has no author:
// the roles of its event govern it.

// giver is what the caller may do with the access to one catalog module.
type giver struct {
	author bool
	// until ends the access of who is not the author; nil: no end.
	until *time.Time
}

// requireGiver refuses a change of the grants of a catalog module by who may give no access to it. It answers nil where
// this rule does not apply: anything but a catalog module.
func (u *Roles) requireGiver(ctx context.Context, repo Repository, actor uuid.UUID, o Object) (*giver, error) {
	if o.ModuleID == uuid.Nil {
		return nil, nil
	}
	ownerEvent, err := rightsRepo.New(repo).ModuleOwner(ctx, o.ModuleID)
	if err != nil {
		return nil, platformErr(err, "Failed to read the owner of the module")
	}
	if ownerEvent != uuid.Nil {
		return nil, nil
	}
	g, archived, err := moduleStanding(ctx, repo, actor, o.ModuleID)
	if err != nil {
		return nil, err
	}
	if g == nil || archived {
		return nil, accessRoleModel.ErrNotAllowed.Err()
	}
	return g, nil
}

// moduleStanding says whether the person is the author of the catalog module or may give access beside them (nil:
// neither), and whether the module is archived.
func moduleStanding(ctx context.Context, repo Repository, actor, moduleID uuid.UUID) (*giver, bool, error) {
	state, err := repo.ModuleAccessState(ctx, moduleID)
	if err != nil {
		return nil, false, platformErr(err, "Failed to read the module")
	}
	author, err := repo.IsModuleAuthor(ctx, postgres.IsModuleAuthorParams{ModuleID: moduleID, UserID: actor})
	if err != nil {
		return nil, false, platformErr(err, "Failed to read the author of the module")
	}
	if author {
		return &giver{author: true}, state.Archived, nil
	}
	share, err := repo.ModuleShare(ctx, postgres.ModuleShareParams{ModuleID: moduleID, UserID: actor})
	if err != nil {
		return nil, false, platformErr(err, "Failed to read your access to the module")
	}
	if !share.Holds {
		return nil, state.Archived, nil
	}
	g := &giver{}
	if !share.Endless {
		g.until = &share.Until
	}
	return g, state.Archived, nil
}

func sameSubject(r postgres.ListAccessGrantsOnRow, subjectType string, subjectID uuid.UUID) bool {
	return r.SubjectType == subjectType && r.SubjectID == subjectID
}

// untouchable says whether the person or group is the author or may give access: only the author changes theirs.
func untouchable(rows []postgres.ListAccessGrantsOnRow, subjectType string, subjectID uuid.UUID) bool {
	return slices.ContainsFunc(rows, func(r postgres.ListAccessGrantsOnRow) bool {
		return sameSubject(r, subjectType, subjectID) && (r.RoleKey == rights.RoleModuleOwner || r.RoleKey == rights.RoleModuleShare)
	})
}

// may checks what who is not the author changes: a level of the dialog, of somebody they may touch.
func (g *giver) may(rows []postgres.ListAccessGrantsOnRow, subjectType string, subjectID uuid.UUID, roles ...string) error {
	if g == nil || g.author {
		return nil
	}
	for _, role := range roles {
		if !moduleDialogRole(role) {
			return accessRoleModel.ErrRoleNotForObject.Err()
		}
	}
	if untouchable(rows, subjectType, subjectID) {
		return accessRoleModel.ErrNotAllowed.Err()
	}
	return nil
}

// within refuses an end later than the caller's own.
func (g *giver) within(end pgtype.Timestamptz) error {
	if g == nil || g.until == nil || end.Valid && !end.Time.After(*g.until) {
		return nil
	}
	return accessRoleModel.ErrExpiryInvalid.Err()
}

// syncShare keeps «May give access» beside the editor grant of one person or group: it lives only with it and ends with
// it. want: nil keeps what is there; editor false takes it away.
func (u *Roles) syncShare(ctx context.Context, repo Repository, actor uuid.UUID, o Object, rows []postgres.ListAccessGrantsOnRow,
	subjectType string, subjectID uuid.UUID, want *bool, editor bool, end pgtype.Timestamptz,
) error {
	i := slices.IndexFunc(rows, func(r postgres.ListAccessGrantsOnRow) bool {
		return r.RoleKey == rights.RoleModuleShare && sameSubject(r, subjectType, subjectID)
	})
	keep := i >= 0
	if want != nil {
		keep = *want
	}
	keep = keep && editor
	changed := i >= 0 && keep && (rows[i].ExpiresAt.Valid != end.Valid || !rows[i].ExpiresAt.Time.Equal(end.Time))
	if keep == (i >= 0) && !changed {
		return nil
	}
	share, err := u.loadRole(ctx, repo, rights.RoleModuleShare)
	if err != nil {
		return err
	}
	if !changed {
		if err = confirmModuleGrant(ctx, o, share); err != nil {
			return err
		}
	}
	action := "grant"
	switch {
	case !keep:
		action = "revoke"
		if err = u.remove(ctx, repo, o, rows[i].ID); err != nil {
			return err
		}
	default:
		if changed {
			action = "update"
		}
		if _, err = repo.UpsertModuleGrant(ctx, postgres.UpsertModuleGrantParams{ModuleID: o.ModuleID, SubjectType: subjectType,
			SubjectID: subjectID, RoleKey: share.Key, GrantedBy: actor, ExpiresAt: end}); err != nil {
			return platformErr(err, "Failed to store the grant")
		}
	}
	return u.logGrant(ctx, repo, actor, action, o, subjectType, subjectID, share.Key, "end: "+endText(end))
}

// grantControls says, row by row, what the caller may do with a grant of a module; the page computes nothing.
func (u *Roles) grantControls(ctx context.Context, actor uuid.UUID, o Object, on rights.Object, rows []postgres.ListAccessGrantsOnRow) (func(postgres.ListAccessGrantsOnRow) (change, remove, share bool), error) {
	nothing := func(postgres.ListAccessGrantsOnRow) (bool, bool, bool) { return false, false, false }
	if o.ModuleID == uuid.Nil {
		return nothing, nil
	}
	held, err := u.checker(u.repo).Access(ctx, actor, on)
	if err != nil {
		return nil, platformErr(err, "Failed to read your rights")
	}
	if !held.Active.Has(rights.ModuleAccessGrant) {
		return nothing, nil
	}
	if on.EventID() != uuid.Nil {
		return func(r postgres.ListAccessGrantsOnRow) (bool, bool, bool) {
			return moduleDialogRole(r.RoleKey), r.RoleKey != rights.RoleModuleOwner, false
		}, nil
	}
	g, archived, err := moduleStanding(ctx, u.repo, actor, o.ModuleID)
	if err != nil {
		return nil, err
	}
	if g == nil || archived {
		return nothing, nil
	}
	mine := map[uuid.UUID]bool{actor: true}
	for _, r := range rows {
		if r.SubjectType != subjectGroup {
			continue
		}
		member, memberErr := u.repo.IsAccessGroupMember(ctx, postgres.IsAccessGroupMemberParams{GroupID: r.SubjectID, UserID: actor})
		if memberErr != nil {
			return nil, platformErr(memberErr, "Failed to check the membership")
		}
		mine[r.SubjectID] = member
	}
	return func(r postgres.ListAccessGrantsOnRow) (bool, bool, bool) {
		if mine[r.SubjectID] || r.RoleKey == rights.RoleModuleOwner {
			return false, false, false
		}
		dialog := moduleDialogRole(r.RoleKey)
		if g.author {
			return dialog, true, r.RoleKey == rights.RoleModuleEditor
		}
		allowed := dialog && !untouchable(rows, r.SubjectType, r.SubjectID)
		return allowed, allowed, false
	}, nil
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
	Role string
	// MayShare adds or takes «May give access» beside «Editor»; nil leaves it. The author alone.
	MayShare  *bool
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
	g, err := u.requireGiver(txCtx, repo, actor, o)
	if err != nil {
		return uuid.Nil, err
	}
	if in.MayShare != nil && (g == nil || !g.author) {
		return uuid.Nil, accessRoleModel.ErrNotAllowed.Err()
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
	if err = g.may(rows, grant.SubjectType, grant.SubjectID, old.Key, role.Key); err != nil {
		return uuid.Nil, err
	}
	if in.MayShare != nil && *in.MayShare && role.Key != rights.RoleModuleEditor {
		return uuid.Nil, accessRoleModel.ErrRoleNotForObject.Err()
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
	if err = g.within(expires); err != nil {
		return uuid.Nil, err
	}
	// «May give access» follows the editor grant of this row.
	if old.Key == rights.RoleModuleEditor || role.Key == rights.RoleModuleEditor {
		if err = u.syncShare(txCtx, repo, actor, o, rows, grant.SubjectType, grant.SubjectID, in.MayShare, role.Key == rights.RoleModuleEditor, expires); err != nil {
			return uuid.Nil, err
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
	state, err := repo.ModuleAccessState(txCtx, moduleID)
	if err != nil {
		return platformErr(err, "Failed to read the module")
	}
	if state.Archived {
		return accessRoleModel.ErrNotAllowed.Err()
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
