// Package access serves the roles of the access model: what a person holds, the roles as data and the grants that give
// them. Every change follows the rules of the model: nobody gives, or puts into a role, a right they do not hold; nobody
// changes their own rights; somebody always holds full access.
package access

import (
	"context"
	"errors"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/rightsRepo"
	"github.com/cybericebox/platform/backend/internal/model"
	accessRoleModel "github.com/cybericebox/platform/backend/internal/model/accessRole"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
)

const (
	maxName        = 120
	maxDescription = 1000
	maxReason      = 500
	// customPrefix starts the key of a role somebody composed.
	customPrefix = "custom_"
)

// Repository is the part of the queries the use case reads and writes; a transaction hands out the same interface.
type Repository interface {
	rightsRepo.Queries
	ListAccessRoles(context.Context, uuid.NullUUID) ([]postgres.ListAccessRolesRow, error)
	CountAccessRoleHolders(context.Context, postgres.CountAccessRoleHoldersParams) ([]postgres.CountAccessRoleHoldersRow, error)
	InsertAccessRoleLog(context.Context, postgres.InsertAccessRoleLogParams) error
	CountOpenRoleInvitations(context.Context, string) (int64, error)
	GetAccessRole(context.Context, string) (postgres.GetAccessRoleRow, error)
	InsertAccessRole(context.Context, postgres.InsertAccessRoleParams) error
	UpdateAccessRole(context.Context, postgres.UpdateAccessRoleParams) error
	DeleteAccessRole(context.Context, string) error
	AddAccessRoleRights(context.Context, postgres.AddAccessRoleRightsParams) error
	RemoveAccessRoleRights(context.Context, postgres.RemoveAccessRoleRightsParams) error
	AccessRoleIsGranted(context.Context, string) (bool, error)
	AccessPersonHoldsRole(context.Context, postgres.AccessPersonHoldsRoleParams) (bool, error)
	ListAccessGrantsOn(context.Context, postgres.ListAccessGrantsOnParams) ([]postgres.ListAccessGrantsOnRow, error)
	ListOwnAccessGrants(context.Context, uuid.UUID) ([]postgres.ListOwnAccessGrantsRow, error)
	ListAccessObjectNames(context.Context, postgres.ListAccessObjectNamesParams) ([]postgres.ListAccessObjectNamesRow, error)
	ListPersonAccessGrants(context.Context, uuid.UUID) ([]postgres.ListPersonAccessGrantsRow, error)
	ListAccessJournal(context.Context, postgres.ListAccessJournalParams) ([]postgres.ListAccessJournalRow, error)
	UpsertPlatformGrant(context.Context, postgres.UpsertPlatformGrantParams) (uuid.UUID, error)
	UpsertEventGrant(context.Context, postgres.UpsertEventGrantParams) (uuid.UUID, error)
	UpsertModuleGrant(context.Context, postgres.UpsertModuleGrantParams) (uuid.UUID, error)
	IsModuleAuthor(context.Context, postgres.IsModuleAuthorParams) (bool, error)
	ModuleShare(context.Context, postgres.ModuleShareParams) (postgres.ModuleShareRow, error)
	ModuleAccessState(context.Context, uuid.UUID) (postgres.ModuleAccessStateRow, error)
	CountModuleEventsBySubject(context.Context, uuid.UUID) ([]postgres.CountModuleEventsBySubjectRow, error)
	DeletePlatformGrant(context.Context, uuid.UUID) error
	DeleteEventGrant(context.Context, uuid.UUID) error
	DeleteModuleGrant(context.Context, uuid.UUID) error
	AccessModuleExists(context.Context, uuid.UUID) (bool, error)
	AccessEventExists(context.Context, uuid.UUID) (bool, error)
	AccessActiveUser(context.Context, uuid.UUID) (uuid.UUID, error)
	AccessUserByEmail(context.Context, string) (postgres.AccessUserByEmailRow, error)
	GetUserByID(context.Context, uuid.UUID) (postgres.User, error)
	LockAccessGroup(context.Context, uuid.UUID) (postgres.LockAccessGroupRow, error)
	ListAccessGroupMembers(context.Context, uuid.UUID) ([]postgres.ListAccessGroupMembersRow, error)
	FindPlatformGrantEnd(context.Context, postgres.FindPlatformGrantEndParams) (pgtype.Timestamptz, error)
	FindEventGrantEnd(context.Context, postgres.FindEventGrantEndParams) (pgtype.Timestamptz, error)
	FindModuleGrantEnd(context.Context, postgres.FindModuleGrantEndParams) (pgtype.Timestamptz, error)
	IsAccessGroupMember(context.Context, postgres.IsAccessGroupMemberParams) (bool, error)
	IsApprovedParticipant(context.Context, postgres.IsApprovedParticipantParams) (bool, error)
	ListGroupMemberParticipants(context.Context, postgres.ListGroupMemberParticipantsParams) ([]uuid.UUID, error)
	LockEventUserAccess(context.Context, postgres.LockEventUserAccessParams) error
	LockFullAccess(context.Context) error
	PermanentFullAccessExists(context.Context) (bool, error)
	InsertAccessLog(context.Context, postgres.InsertAccessLogParams) error
}

// UnitOfWorker opens a transaction over the repository.
type UnitOfWorker = postgres.IUnitOfWorker[Repository]

// Roles is the use case of roles and grants.
type Roles struct {
	repo    Repository
	uow     UnitOfWorker
	factors rights.Factors
	now     func() time.Time
}

// New builds the use case. factors says who has a second factor; now is the clock (nil: time.Now).
func New(repo Repository, uow UnitOfWorker, factors rights.Factors, now func() time.Time) *Roles {
	if now == nil {
		now = time.Now
	}
	return &Roles{repo: repo, uow: uow, factors: factors, now: now}
}

func actorID(ctx context.Context) (uuid.UUID, error) {
	claims, ok := rbac.CurrentUserSessionFromContext(ctx)
	if !ok || claims.UserID == uuid.Nil {
		return uuid.Nil, accessRoleModel.ErrNotAllowed.Err()
	}
	return claims.UserID, nil
}

func platformErr(err error, message string) error {
	return model.ErrPlatform.WithError(err).WithMessage(message).Err()
}

func (u *Roles) checker(repo Repository) *rights.Checker {
	return rights.NewChecker(rightsRepo.New(repo), u.factors, u.now)
}

// Object is what roles are given on: everything (the zero value), one event or one module.
type Object struct {
	EventID  uuid.UUID
	ModuleID uuid.UUID
}

func (o Object) scopeType() string {
	switch {
	case o.ModuleID != uuid.Nil:
		return "module"
	case o.EventID != uuid.Nil:
		return "event"
	}
	return "platform"
}

// target is the object as the checker asks about it; it also says that the object is there.
func (u *Roles) target(ctx context.Context, repo Repository, o Object) (rights.Object, error) {
	switch {
	case o.ModuleID != uuid.Nil:
		exists, err := repo.AccessModuleExists(ctx, o.ModuleID)
		if err != nil {
			return rights.Object{}, platformErr(err, "Failed to read the module")
		}
		if !exists {
			return rights.Object{}, accessRoleModel.ErrObjectNotFound.Err()
		}
		owner, err := rightsRepo.New(repo).ModuleOwner(ctx, o.ModuleID)
		if err != nil {
			return rights.Object{}, platformErr(err, "Failed to read the owner of the module")
		}
		return rights.Module(o.ModuleID, owner), nil
	case o.EventID != uuid.Nil:
		exists, err := repo.AccessEventExists(ctx, o.EventID)
		if err != nil {
			return rights.Object{}, platformErr(err, "Failed to read the event")
		}
		if !exists {
			return rights.Object{}, accessRoleModel.ErrObjectNotFound.Err()
		}
		return rights.Event(o.EventID), nil
	}
	return rights.All(), nil
}

// require refuses a caller who does not hold the right on the object.
func (u *Roles) require(ctx context.Context, repo Repository, actor uuid.UUID, right rights.Right, on rights.Object) error {
	ok, err := u.checker(repo).Check(ctx, actor, right, on)
	if err != nil {
		return err
	}
	if !ok {
		return accessRoleModel.ErrNotAllowed.Err()
	}
	return nil
}

// requireHolds is the delegation rule: the caller holds every one of the rights on the object, awake.
func (u *Roles) requireHolds(ctx context.Context, repo Repository, actor uuid.UUID, want rights.Set, on rights.Object) error {
	held, err := u.checker(repo).Access(ctx, actor, on)
	if err != nil {
		return err
	}
	missing := held.Active.Missing(want)
	if len(missing) == 0 {
		return nil
	}
	for _, r := range missing {
		if held.Inactive.Has(r) {
			return secondFactorNeeded()
		}
	}
	return accessRoleModel.ErrNotHeld.Err()
}

// RequireAccessRight refuses a caller who does not hold the right on the object.
func (u *Roles) RequireAccessRight(ctx context.Context, o Object, right rights.Right) error {
	actor, err := actorID(ctx)
	if err != nil {
		return err
	}
	on, err := u.target(ctx, u.repo, o)
	if err != nil {
		return err
	}
	return u.require(ctx, u.repo, actor, right, on)
}

// Role is a role as it is stored.
type Role struct {
	Key         string
	Name        string
	Description string
	Kind        rights.Kind
	EventID     *uuid.UUID
	Builtin     bool
	System      bool
	Rights      []rights.Right
	// HoldersPeople and HoldersGroups are filled by the lists and the change of a role.
	HoldersPeople, HoldersGroups int64
}

// held is the set the role gives; the role of full access gives every right.
func (r Role) held() rights.Set {
	if r.Builtin {
		return rights.AllRights()
	}
	return rights.NewSet(r.Rights...)
}

func ptr(id uuid.NullUUID) *uuid.UUID {
	if !id.Valid {
		return nil
	}
	return &id.UUID
}

func nullable(id uuid.UUID) uuid.NullUUID { return uuid.NullUUID{UUID: id, Valid: id != uuid.Nil} }

func roleOf(key, name, description, kind string, eventID uuid.NullUUID, builtin, system bool, names []string) Role {
	set := rights.Set{}
	for _, n := range names {
		set.Add(rights.Right(n))
	}
	out := Role{Key: key, Name: name, Description: description, Kind: rights.Kind(kind), EventID: ptr(eventID), Builtin: builtin, System: system, Rights: set.List()}
	if builtin {
		out.Rights = rights.AllRights().List()
	}
	return out
}

func (u *Roles) loadRole(ctx context.Context, repo Repository, key string) (Role, error) {
	row, err := repo.GetAccessRole(ctx, key)
	if errors.Is(err, pgx.ErrNoRows) {
		return Role{}, accessRoleModel.ErrRoleNotFound.Err()
	}
	if err != nil {
		return Role{}, platformErr(err, "Failed to read the role")
	}
	return roleOf(row.Key, row.Name, row.Description, row.Kind, row.EventID, row.Builtin, row.System, row.Rights), nil
}

// ListAccessRoles lists the roles of the platform, or those an event can give (the ready ones and its own).
func (u *Roles) ListAccessRoles(ctx context.Context, eventID uuid.UUID) ([]Role, error) {
	actor, err := actorID(ctx)
	if err != nil {
		return nil, err
	}
	right := rights.RolesView
	if eventID != uuid.Nil {
		right = rights.EventStaffView
	}
	on, err := u.target(ctx, u.repo, Object{EventID: eventID})
	if err != nil {
		return nil, err
	}
	if err = u.require(ctx, u.repo, actor, right, on); err != nil {
		return nil, err
	}
	rows, err := u.repo.ListAccessRoles(ctx, nullable(eventID))
	if err != nil {
		return nil, platformErr(err, "Failed to list the roles")
	}
	out := make([]Role, 0, len(rows))
	for _, row := range rows {
		if eventID != uuid.Nil && rights.Kind(row.Kind) != rights.KindEvent {
			continue
		}
		out = append(out, roleOf(row.Key, row.Name, row.Description, row.Kind, row.EventID, row.Builtin, row.System, row.Rights))
	}
	return out, u.withHolders(ctx, u.repo, Object{EventID: eventID}, out)
}

// ListModuleRoles lists the roles that can be given on a module, for whoever gives access to it.
func (u *Roles) ListModuleRoles(ctx context.Context, moduleID uuid.UUID) ([]Role, error) {
	actor, err := actorID(ctx)
	if err != nil {
		return nil, err
	}
	on, err := u.target(ctx, u.repo, Object{ModuleID: moduleID})
	if err != nil {
		return nil, err
	}
	if err = u.require(ctx, u.repo, actor, rights.ModuleAccessGrant, on); err != nil {
		return nil, err
	}
	rows, err := u.repo.ListAccessRoles(ctx, uuid.NullUUID{})
	if err != nil {
		return nil, platformErr(err, "Failed to list the roles")
	}
	var out []Role
	for _, row := range rows {
		if !moduleDialogRole(row.Key) {
			continue
		}
		out = append(out, roleOf(row.Key, row.Name, row.Description, row.Kind, row.EventID, row.Builtin, row.System, row.Rights))
	}
	return out, u.withHolders(ctx, u.repo, Object{ModuleID: moduleID}, out)
}

// holders counts who holds each role on the object (anywhere for the platform); with live, grants that ran out are
// not counted.
func (u *Roles) holders(ctx context.Context, repo Repository, o Object, live bool) (map[string]postgres.CountAccessRoleHoldersRow, error) {
	rows, err := repo.CountAccessRoleHolders(ctx, postgres.CountAccessRoleHoldersParams{EventID: nullable(o.EventID), ModuleID: nullable(o.ModuleID), Live: live})
	if err != nil {
		return nil, platformErr(err, "Failed to count who holds the roles")
	}
	out := make(map[string]postgres.CountAccessRoleHoldersRow, len(rows))
	for _, row := range rows {
		out[row.RoleKey] = row
	}
	return out, nil
}

func (u *Roles) withHolders(ctx context.Context, repo Repository, o Object, roles []Role) error {
	counts, err := u.holders(ctx, repo, o, true)
	if err != nil {
		return err
	}
	for i := range roles {
		c := counts[roles[i].Key]
		roles[i].HoldersPeople, roles[i].HoldersGroups = c.People, c.Groups
	}
	return nil
}

// RoleInput is a role to compose or change. The kind of a role never changes.
type RoleInput struct {
	Name        string
	Description string
	Kind        rights.Kind
	Rights      []rights.Right
}

func clean(in RoleInput) (RoleInput, error) {
	in.Name, in.Description = strings.TrimSpace(in.Name), strings.TrimSpace(in.Description)
	if in.Name == "" || utf8.RuneCountInString(in.Name) > maxName || utf8.RuneCountInString(in.Description) > maxDescription {
		return in, accessRoleModel.ErrRoleNameInvalid.Err()
	}
	in.Rights = slices.Clone(in.Rights)
	return in, nil
}

func checkRights(kind rights.Kind, rs []rights.Right) error {
	if len(rs) == 0 {
		return accessRoleModel.ErrRoleRightsInvalid.Err()
	}
	problems := rights.Problems(kind, rs)
	if len(problems) == 0 {
		return nil
	}
	details := make([]string, len(problems))
	for i, p := range problems {
		details[i] = strings.TrimSpace(string(p.Right) + " " + string(p.Reason) + " " + string(p.Needs))
	}
	return accessRoleModel.ErrRoleRightsInvalid.WithContext("problems", strings.Join(details, "; ")).Err()
}

// requireComposer: platform roles are composed with roles.manage, the roles of one event by those who give its staff
// roles.
func (u *Roles) requireComposer(ctx context.Context, repo Repository, actor uuid.UUID, eventID uuid.UUID) (rights.Object, error) {
	on, err := u.target(ctx, repo, Object{EventID: eventID})
	if err != nil {
		return on, err
	}
	right := rights.RolesManage
	if eventID != uuid.Nil {
		right = rights.EventStaffGrant
	}
	return on, u.require(ctx, repo, actor, right, on)
}

// logRole writes a change of a role with the name it has and the rights it gained and lost, so a role is not widened
// unnoticed.
func (u *Roles) logRole(ctx context.Context, repo Repository, actor uuid.UUID, action string, eventID uuid.UUID, key, name string, added, removed []rights.Right) error {
	scope := Object{EventID: eventID}.scopeType()
	if err := repo.InsertAccessRoleLog(ctx, postgres.InsertAccessRoleLogParams{ActorID: actor, Action: action, ScopeType: scope,
		EventID: nullable(eventID), RoleKey: key, RoleName: name, AddedRights: names(added), RemovedRights: names(removed)}); err != nil {
		return platformErr(err, "Failed to journal the change")
	}
	return nil
}

func nameTaken(err error) bool {
	var pg *pgconn.PgError
	return errors.As(err, &pg) && pg.Code == "23505"
}

// CreateAccessRole composes a role of the platform, or of one event.
func (u *Roles) CreateAccessRole(ctx context.Context, eventID uuid.UUID, in RoleInput) (Role, error) {
	actor, err := actorID(ctx)
	if err != nil {
		return Role{}, err
	}
	if in, err = clean(in); err != nil {
		return Role{}, err
	}
	if eventID != uuid.Nil {
		in.Kind = rights.KindEvent
	}
	if err = checkRights(in.Kind, in.Rights); err != nil {
		return Role{}, err
	}
	txCtx, repo, unit, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return Role{}, err
	}
	defer func() { _ = unit.Restore() }()
	on, err := u.requireComposer(txCtx, repo, actor, eventID)
	if err != nil {
		return Role{}, err
	}
	set := rights.NewSet(in.Rights...)
	if err = u.requireHolds(txCtx, repo, actor, set, on); err != nil {
		return Role{}, err
	}
	id, err := uuid.NewV7()
	if err != nil {
		return Role{}, platformErr(err, "Failed to make the key of the role")
	}
	key := customPrefix + strings.ReplaceAll(id.String(), "-", "")
	if err = repo.InsertAccessRole(txCtx, postgres.InsertAccessRoleParams{Key: key, Name: in.Name, Description: in.Description,
		Kind: string(in.Kind), EventID: nullable(eventID), CreatedBy: actor}); err != nil {
		if nameTaken(err) {
			return Role{}, accessRoleModel.ErrRoleNameTaken.Err()
		}
		return Role{}, platformErr(err, "Failed to create the role")
	}
	if err = repo.AddAccessRoleRights(txCtx, postgres.AddAccessRoleRightsParams{RoleKey: key, RightKeys: names(set.List())}); err != nil {
		return Role{}, platformErr(err, "Failed to store the rights of the role")
	}
	if err = u.logRole(txCtx, repo, actor, "role.create", eventID, key, in.Name, set.List(), nil); err != nil {
		return Role{}, err
	}
	out, err := u.loadRole(txCtx, repo, key)
	if err != nil {
		return Role{}, err
	}
	if err = unit.Save(); err != nil {
		return Role{}, platformErr(err, "Failed to save the role")
	}
	return out, nil
}

func names(rs []rights.Right) []string {
	out := make([]string, len(rs))
	for i, r := range rs {
		out[i] = string(r)
	}
	return out
}

// editableRole reads a role the caller may change through this path (eventID: the event whose own roles are edited) and
// refuses one they hold themselves.
func (u *Roles) editableRole(ctx context.Context, repo Repository, actor, eventID uuid.UUID, key string) (Role, rights.Object, error) {
	on, err := u.requireComposer(ctx, repo, actor, eventID)
	if err != nil {
		return Role{}, on, err
	}
	role, err := u.loadRole(ctx, repo, key)
	if err != nil {
		return Role{}, on, err
	}
	// The path of an event reaches its own roles only, the path of the platform the others.
	if (role.EventID == nil) != (eventID == uuid.Nil) || role.EventID != nil && *role.EventID != eventID {
		return Role{}, on, accessRoleModel.ErrRoleNotFound.Err()
	}
	if role.Builtin {
		return Role{}, on, accessRoleModel.ErrRoleFixed.Err()
	}
	holds, err := repo.AccessPersonHoldsRole(ctx, postgres.AccessPersonHoldsRoleParams{UserID: actor, RoleKey: key})
	if err != nil {
		return Role{}, on, platformErr(err, "Failed to check your roles")
	}
	if holds {
		return Role{}, on, accessRoleModel.ErrOwnRights.Err()
	}
	return role, on, u.requireHolds(ctx, repo, actor, role.held(), on)
}

// UpdateAccessRole changes the name and the rights of a role. It reaches every holder at once.
func (u *Roles) UpdateAccessRole(ctx context.Context, eventID uuid.UUID, key string, in RoleInput) (Role, error) {
	actor, err := actorID(ctx)
	if err != nil {
		return Role{}, err
	}
	if in, err = clean(in); err != nil {
		return Role{}, err
	}
	txCtx, repo, unit, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return Role{}, err
	}
	defer func() { _ = unit.Restore() }()
	role, on, err := u.editableRole(txCtx, repo, actor, eventID, key)
	if err != nil {
		return Role{}, err
	}
	if err = checkRights(role.Kind, in.Rights); err != nil {
		return Role{}, err
	}
	next := rights.NewSet(in.Rights...)
	if err = u.requireHolds(txCtx, repo, actor, next, on); err != nil {
		return Role{}, err
	}
	if err = repo.UpdateAccessRole(txCtx, postgres.UpdateAccessRoleParams{Key: key, Name: in.Name, Description: in.Description}); err != nil {
		if nameTaken(err) {
			return Role{}, accessRoleModel.ErrRoleNameTaken.Err()
		}
		return Role{}, platformErr(err, "Failed to update the role")
	}
	old := role.held()
	gone, added := next.Missing(old), old.Missing(next)
	if len(gone) > 0 {
		if err = repo.RemoveAccessRoleRights(txCtx, postgres.RemoveAccessRoleRightsParams{RoleKey: key, RightKeys: names(gone)}); err != nil {
			return Role{}, platformErr(err, "Failed to take rights out of the role")
		}
	}
	if len(added) > 0 {
		if err = repo.AddAccessRoleRights(txCtx, postgres.AddAccessRoleRightsParams{RoleKey: key, RightKeys: names(added)}); err != nil {
			return Role{}, platformErr(err, "Failed to add rights to the role")
		}
	}
	if err = u.logRole(txCtx, repo, actor, "role.update", eventID, key, in.Name, added, gone); err != nil {
		return Role{}, err
	}
	out, err := u.loadRole(txCtx, repo, key)
	if err != nil {
		return Role{}, err
	}
	counted := []Role{out}
	if err = u.withHolders(txCtx, repo, Object{EventID: eventID}, counted); err != nil {
		return Role{}, err
	}
	if err = unit.Save(); err != nil {
		return Role{}, platformErr(err, "Failed to save the role")
	}
	return counted[0], nil
}

// DeleteAccessRole removes a role nobody holds.
func (u *Roles) DeleteAccessRole(ctx context.Context, eventID uuid.UUID, key string) error {
	actor, err := actorID(ctx)
	if err != nil {
		return err
	}
	txCtx, repo, unit, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = unit.Restore() }()
	role, _, err := u.editableRole(txCtx, repo, actor, eventID, key)
	if err != nil {
		return err
	}
	if role.System {
		return accessRoleModel.ErrRoleFixed.Err()
	}
	granted, err := repo.AccessRoleIsGranted(txCtx, key)
	if err != nil {
		return platformErr(err, "Failed to check who holds the role")
	}
	if granted {
		// Who holds it, run-out grants and invitations included: all of them keep the role.
		counts, countErr := u.holders(txCtx, repo, Object{}, false)
		if countErr != nil {
			return countErr
		}
		invited, countErr := repo.CountOpenRoleInvitations(txCtx, key)
		if countErr != nil {
			return platformErr(countErr, "Failed to count the invitations of the role")
		}
		held := counts[key]
		return accessRoleModel.ErrRoleInUse.WithPublicContext("people", held.People).WithPublicContext("groups", held.Groups).
			WithPublicContext("objects", held.Objects).WithPublicContext("invitations", invited).Err()
	}
	if err = repo.DeleteAccessRole(txCtx, key); err != nil {
		return platformErr(err, "Failed to delete the role")
	}
	if err = u.logRole(txCtx, repo, actor, "role.delete", eventID, key, role.Name, nil, role.Rights); err != nil {
		return err
	}
	if err = unit.Save(); err != nil {
		return platformErr(err, "Failed to save the role")
	}
	return nil
}
