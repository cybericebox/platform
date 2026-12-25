// Package accessGroup is the admin side of the access groups (access-control spec §5.1, §6.4, Q17): a named set of
// people that holds built-in roles at the platform or at one event, like a person. A member holds what the group
// holds while the group is not archived.
//
// The rules of §6.4 live here, not in the route gate, because they depend on the request body:
//   - the delegation rule: a group is given only what the caller holds at that scope, and a member is added only by
//     someone who could grant everything the group holds;
//   - nobody changes their own access: no change to a group the caller is in, no own membership change;
//   - the owner of an event is a person, never a group; a role that holds "*" is not given to a group;
//   - an approved participant cannot become staff of the event, so no member of a group that holds a grant at an event
//     is such a participant.
//
// The grants themselves reach the members through the evaluator (the grant queries join the memberships), and every
// change bumps users.access_version of the people it reaches in the same transaction (migration 0271).
package accessGroup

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
	"github.com/cybericebox/platform/backend/internal/model"
	accessGroupModel "github.com/cybericebox/platform/backend/internal/model/accessGroup"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	secondFactorModel "github.com/cybericebox/platform/backend/internal/model/secondFactor"
	accessUseCase "github.com/cybericebox/platform/backend/internal/useCase/access"
)

const (
	maxNameLength        = 120
	maxDescriptionLength = 1000
	scopePlatform        = "platform"
)

// Repository is what the use case reads and writes: a part of the sqlc queries. A transaction hands out the same
// interface bound to the transaction.
type Repository interface {
	CreateAccessGroup(ctx context.Context, arg postgres.CreateAccessGroupParams) (postgres.CreateAccessGroupRow, error)
	GetAccessGroup(ctx context.Context, id uuid.UUID) (postgres.GetAccessGroupRow, error)
	LockAccessGroup(ctx context.Context, id uuid.UUID) (postgres.LockAccessGroupRow, error)
	ListAccessGroups(ctx context.Context, arg postgres.ListAccessGroupsParams) ([]postgres.ListAccessGroupsRow, error)
	UpdateAccessGroup(ctx context.Context, arg postgres.UpdateAccessGroupParams) (postgres.UpdateAccessGroupRow, error)
	ArchiveAccessGroup(ctx context.Context, id uuid.UUID) (int64, error)
	ListAccessGroupMembers(ctx context.Context, groupID uuid.UUID) ([]postgres.ListAccessGroupMembersRow, error)
	IsAccessGroupMember(ctx context.Context, arg postgres.IsAccessGroupMemberParams) (bool, error)
	AddAccessGroupMember(ctx context.Context, arg postgres.AddAccessGroupMemberParams) (int64, error)
	RemoveAccessGroupMember(ctx context.Context, arg postgres.RemoveAccessGroupMemberParams) (int64, error)
	ListAccessGroupGrants(ctx context.Context, subjectID uuid.UUID) ([]postgres.ListAccessGroupGrantsRow, error)
	GetAccessRole(ctx context.Context, key string) (postgres.GetAccessRoleRow, error)
	ListLiveAccessGroupGrants(ctx context.Context, subjectID uuid.UUID) ([]postgres.ListLiveAccessGroupGrantsRow, error)
	IsApprovedParticipant(ctx context.Context, arg postgres.IsApprovedParticipantParams) (bool, error)
	AccessActiveUser(ctx context.Context, id uuid.UUID) (uuid.UUID, error)
	LockEventUserAccess(ctx context.Context, arg postgres.LockEventUserAccessParams) error
	LockFullAccess(ctx context.Context) error
	PermanentFullAccessExists(ctx context.Context) (bool, error)
	InsertAccessGroupLog(ctx context.Context, arg postgres.InsertAccessGroupLogParams) error
}

// UnitOfWorker opens a transaction over the repository.
type UnitOfWorker = postgres.IUnitOfWorker[Repository]

// Groups serves the access groups.
type Groups struct {
	repo     Repository
	uow      UnitOfWorker
	rights   *rights.Checker
	accounts *rights.Accounts
	now      func() time.Time
}

// New builds the use case; now is the clock (nil: time.Now).
func New(repo Repository, uow UnitOfWorker, checker *rights.Checker, records rights.Records, now func() time.Time) *Groups {
	if now == nil {
		now = time.Now
	}
	return &Groups{repo: repo, uow: uow, rights: checker, accounts: rights.NewAccounts(checker, records), now: now}
}

// Group is a group with the number of its members.
type Group struct {
	ID          uuid.UUID
	Name        string
	Description string
	CreatedBy   *uuid.UUID
	CreatedAt   time.Time
	UpdatedAt   time.Time
	ArchivedAt  *time.Time
	MemberCount int64
	// Roles is filled only by ListGroups: the keys of the roles the group holds now, on anything.
	Roles []string
}

// Filter narrows the list of groups. MemberIDs keeps only the groups any of these people is in.
type Filter struct {
	IncludeArchived bool
	MemberIDs       []uuid.UUID
}

// Member is one member of a group.
type Member struct {
	UserID    uuid.UUID
	Email     string
	FirstName string
	LastName  string
	AddedBy   *uuid.UUID
	AddedAt   time.Time
}

// GroupView is a group with its members. Members are nil for a caller without access.groups.manage (spec A.3.14 N9).
type GroupView struct {
	Group
	Members []Member
}

// Grant is a role granted to a group on everything, on one event or on one module.
type Grant struct {
	ID        uuid.UUID
	Scope     string
	EventID   *uuid.UUID
	Role      string
	GrantedBy *uuid.UUID
	GrantedAt time.Time
	ExpiresAt *time.Time
	Reason    string
	ModuleID  *uuid.UUID
	// RoleName and ObjectName are the names to show; a ready role keeps its key, the client has its own words.
	RoleName   string
	ObjectName string
}

// subject is the person who acts.
type subject struct{ UserID uuid.UUID }

// caller is the signed-in user of the request.
func caller(ctx context.Context) (subject, error) {
	claims, ok := rbac.CurrentUserSessionFromContext(ctx)
	if !ok {
		return subject{}, model.ErrPlatform.WithMessage("no session on the request").Err()
	}
	return subject{UserID: claims.UserID}, nil
}

func nullID(id uuid.UUID) uuid.NullUUID { return uuid.NullUUID{UUID: id, Valid: true} }

func idPtr(n uuid.NullUUID) *uuid.UUID {
	if !n.Valid {
		return nil
	}
	id := n.UUID
	return &id
}

func timePtr(t pgtype.Timestamptz) *time.Time {
	if !t.Valid {
		return nil
	}
	v := t.Time
	return &v
}

func platformErr(err error, msg string) error {
	return model.ErrPlatform.WithError(err).WithMessage(msg).Err()
}

// cleanName trims and validates the name and the description of a group.
func cleanName(name, description string) (string, string, error) {
	name = strings.TrimSpace(name)
	description = strings.TrimSpace(description)
	if name == "" || utf8.RuneCountInString(name) > maxNameLength || utf8.RuneCountInString(description) > maxDescriptionLength {
		return "", "", accessGroupModel.ErrGroupNameInvalid.Err()
	}
	return name, description, nil
}

func isUniqueViolation(err error) bool {
	var pg *pgconn.PgError
	return errors.As(err, &pg) && pg.Code == "23505"
}

// ListGroups lists the groups, the archived ones too when asked. No members. What the groups hold and who is in them is
// only for a caller who holds access.groups.manage, as in GetGroup: anyone else gets no roles, and the filter by a
// person finds nothing.
func (u *Groups) ListGroups(ctx context.Context, f Filter) ([]Group, error) {
	s, err := caller(ctx)
	if err != nil {
		return nil, err
	}
	access, err := u.rights.Access(ctx, s.UserID, rights.All())
	if err != nil {
		return nil, platformErr(err, "Failed to check the access")
	}
	manages := access.Active.Has(rights.GroupsManage)
	arg := postgres.ListAccessGroupsParams{IncludeArchived: f.IncludeArchived}
	if len(f.MemberIDs) > 0 {
		if !manages {
			return []Group{}, nil
		}
		arg.MemberIds = f.MemberIDs
	}
	rows, err := u.repo.ListAccessGroups(ctx, arg)
	if err != nil {
		return nil, platformErr(err, "Failed to list access groups")
	}
	out := make([]Group, len(rows))
	for i, r := range rows {
		out[i] = Group{r.ID, r.Name, r.Description, idPtr(r.CreatedBy), r.CreatedAt, r.UpdatedAt, timePtr(r.ArchivedAt), r.MemberCount, nil}
		if manages {
			out[i].Roles = r.Roles
		}
	}
	return out, nil
}

// GetGroup reads one group. The members are listed only for a caller who holds access.groups.manage.
func (u *Groups) GetGroup(ctx context.Context, id uuid.UUID) (GroupView, error) {
	s, err := caller(ctx)
	if err != nil {
		return GroupView{}, err
	}
	row, err := u.repo.GetAccessGroup(ctx, id)
	if err != nil {
		return GroupView{}, notFoundOr(err, "Failed to read the access group")
	}
	view := GroupView{Group: Group{row.ID, row.Name, row.Description, idPtr(row.CreatedBy), row.CreatedAt, row.UpdatedAt, timePtr(row.ArchivedAt), row.MemberCount, nil}}
	access, err := u.rights.Access(ctx, s.UserID, rights.All())
	if err != nil {
		return GroupView{}, platformErr(err, "Failed to check the access")
	}
	if !access.Active.Has(rights.GroupsManage) {
		return view, nil
	}
	members, err := u.repo.ListAccessGroupMembers(ctx, id)
	if err != nil {
		return GroupView{}, platformErr(err, "Failed to list the members of the group")
	}
	view.Members = make([]Member, len(members))
	for i, m := range members {
		view.Members[i] = Member{m.UserID, m.Email, m.FirstName, m.LastName, idPtr(m.AddedBy), m.AddedAt}
	}
	return view, nil
}

func notFoundOr(err error, msg string) error {
	if errors.Is(err, pgx.ErrNoRows) {
		return accessGroupModel.ErrGroupNotFound.Err()
	}
	return platformErr(err, msg)
}

// CreateGroup creates a group.
func (u *Groups) CreateGroup(ctx context.Context, name, description string) (Group, error) {
	s, err := caller(ctx)
	if err != nil {
		return Group{}, err
	}
	name, description, err = cleanName(name, description)
	if err != nil {
		return Group{}, err
	}
	txCtx, repo, uow, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return Group{}, err
	}
	defer func() { _ = uow.Restore() }()
	row, err := repo.CreateAccessGroup(txCtx, postgres.CreateAccessGroupParams{Name: name, Description: description, CreatedBy: nullID(s.UserID)})
	if err != nil {
		if isUniqueViolation(err) {
			return Group{}, accessGroupModel.ErrGroupNameTaken.Err()
		}
		return Group{}, platformErr(err, "Failed to create the access group")
	}
	if err := u.log(txCtx, repo, s, "group.create", row.ID, row.ID, "group", "", "", scopePlatform, uuid.Nil); err != nil {
		return Group{}, err
	}
	if err := uow.Save(); err != nil {
		return Group{}, platformErr(err, "Failed to save the access group")
	}
	return Group{row.ID, row.Name, row.Description, idPtr(row.CreatedBy), row.CreatedAt, row.UpdatedAt, timePtr(row.ArchivedAt), row.MemberCount, nil}, nil
}

// lockGroup locks the group row for the transaction and refuses a group the caller is in (spec §6.4) or an archived one
// when the change needs a live group.
func (u *Groups) lockGroup(ctx context.Context, repo Repository, s subject, id uuid.UUID, needLive bool) error {
	row, err := repo.LockAccessGroup(ctx, id)
	if err != nil {
		return notFoundOr(err, "Failed to lock the access group")
	}
	member, err := repo.IsAccessGroupMember(ctx, postgres.IsAccessGroupMemberParams{GroupID: id, UserID: s.UserID})
	if err != nil {
		return platformErr(err, "Failed to check the membership")
	}
	if member {
		return accessGroupModel.ErrOwnGroup.Err()
	}
	if needLive && row.ArchivedAt.Valid {
		return accessGroupModel.ErrGroupArchived.Err()
	}
	return nil
}

// UpdateGroup renames a group or changes its description.
func (u *Groups) UpdateGroup(ctx context.Context, id uuid.UUID, name, description string) (Group, error) {
	s, err := caller(ctx)
	if err != nil {
		return Group{}, err
	}
	name, description, err = cleanName(name, description)
	if err != nil {
		return Group{}, err
	}
	txCtx, repo, uow, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return Group{}, err
	}
	defer func() { _ = uow.Restore() }()
	if err := u.lockGroup(txCtx, repo, s, id, true); err != nil {
		return Group{}, err
	}
	if err := u.requireHoldsGroup(txCtx, repo, s.UserID, id); err != nil {
		return Group{}, err
	}
	row, err := repo.UpdateAccessGroup(txCtx, postgres.UpdateAccessGroupParams{ID: id, Name: name, Description: description})
	if err != nil {
		if isUniqueViolation(err) {
			return Group{}, accessGroupModel.ErrGroupNameTaken.Err()
		}
		return Group{}, notFoundOr(err, "Failed to update the access group")
	}
	if err := u.log(txCtx, repo, s, "group.update", id, id, "group", "", "", scopePlatform, uuid.Nil); err != nil {
		return Group{}, err
	}
	if err := uow.Save(); err != nil {
		return Group{}, platformErr(err, "Failed to save the access group")
	}
	return Group{row.ID, row.Name, row.Description, idPtr(row.CreatedBy), row.CreatedAt, row.UpdatedAt, timePtr(row.ArchivedAt), row.MemberCount, nil}, nil
}

// ArchiveGroup archives a group: its grants stop reaching the members at once (the next request of each).
func (u *Groups) ArchiveGroup(ctx context.Context, id uuid.UUID) error {
	s, err := caller(ctx)
	if err != nil {
		return err
	}
	txCtx, repo, uow, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = uow.Restore() }()
	if err := u.lockGroup(txCtx, repo, s, id, true); err != nil {
		return err
	}
	if err := u.requireHoldsGroup(txCtx, repo, s.UserID, id); err != nil {
		return err
	}
	// Deleting a group that has people takes what it gives from them.
	members, err := repo.ListAccessGroupMembers(txCtx, id)
	if err != nil {
		return platformErr(err, "Failed to read the members of the access group")
	}
	if len(members) > 0 {
		if err := secondFactorModel.RequireConfirmation(ctx); err != nil {
			return err
		}
	}
	if err := accessUseCase.KeepFullAccess(txCtx, repo, func() error {
		if _, err := repo.ArchiveAccessGroup(txCtx, id); err != nil {
			return platformErr(err, "Failed to archive the access group")
		}
		return nil
	}); err != nil {
		return err
	}
	if err := u.log(txCtx, repo, s, "group.archive", id, id, "group", "", "", scopePlatform, uuid.Nil); err != nil {
		return err
	}
	if err := uow.Save(); err != nil {
		return platformErr(err, "Failed to save the access group")
	}
	return nil
}

// AddMember adds a person to a group. The caller must be able to grant everything the group holds, and no member
// may be an approved participant of an event where the group holds a grant.
func (u *Groups) AddMember(ctx context.Context, groupID, userID uuid.UUID) error {
	s, err := caller(ctx)
	if err != nil {
		return err
	}
	if userID == s.UserID {
		return accessGroupModel.ErrOwnMembership.Err()
	}
	txCtx, repo, uow, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = uow.Restore() }()
	if err := u.lockGroup(txCtx, repo, s, groupID, true); err != nil {
		return err
	}
	_, err = repo.AccessActiveUser(txCtx, userID)
	if errors.Is(err, pgx.ErrNoRows) {
		return accessGroupModel.ErrMemberNotFound.Err()
	}
	if err != nil {
		return platformErr(err, "Failed to check the person")
	}
	// The caller changes the access only of an account whose rights they hold.
	if err := u.requireManageable(ctx, s.UserID, userID); err != nil {
		return err
	}
	held, err := repo.ListLiveAccessGroupGrants(txCtx, groupID)
	if err != nil {
		return platformErr(err, "Failed to read the grants of the group")
	}
	// Serialise with the approval of the person at each event the group holds (write skew): the lock is taken before
	// the participation is read, in the order of the event ids.
	events := make([]uuid.UUID, 0, len(held))
	for _, g := range held {
		if !g.ExerciseID.Valid && g.EventID.Valid && !slices.Contains(events, g.EventID.UUID) {
			events = append(events, g.EventID.UUID)
		}
	}
	slices.SortFunc(events, func(a, b uuid.UUID) int { return strings.Compare(a.String(), b.String()) })
	for _, e := range events {
		if err := u.lockEventUser(txCtx, repo, e, userID); err != nil {
			return err
		}
	}
	for _, g := range held {
		if !g.ExerciseID.Valid && g.EventID.Valid {
			participant, err := repo.IsApprovedParticipant(txCtx, postgres.IsApprovedParticipantParams{EventID: g.EventID.UUID, UserID: userID})
			if err != nil {
				return platformErr(err, "Failed to check the participation")
			}
			if participant {
				return accessGroupModel.ErrParticipantConflict.Err()
			}
		}
		if err := u.requireHolds(txCtx, repo, s.UserID, g); err != nil {
			return err
		}
	}
	added, err := repo.AddAccessGroupMember(txCtx, postgres.AddAccessGroupMemberParams{GroupID: groupID, UserID: userID, AddedBy: nullID(s.UserID)})
	if err != nil {
		return platformErr(err, "Failed to add the member")
	}
	if added > 0 {
		if err := u.log(txCtx, repo, s, "member.add", groupID, userID, "user", "", "", scopePlatform, uuid.Nil); err != nil {
			return err
		}
	}
	if err := uow.Save(); err != nil {
		return platformErr(err, "Failed to save the member")
	}
	return nil
}

// RemoveMember removes a person from a group.
func (u *Groups) RemoveMember(ctx context.Context, groupID, userID uuid.UUID) error {
	s, err := caller(ctx)
	if err != nil {
		return err
	}
	if userID == s.UserID {
		return accessGroupModel.ErrOwnMembership.Err()
	}
	txCtx, repo, uow, err := u.uow.UnitOfWork(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = uow.Restore() }()
	if err := u.lockGroup(txCtx, repo, s, groupID, false); err != nil {
		return err
	}
	// A caller who does not hold what the person holds cannot take access from them either.
	if err := u.requireManageable(ctx, s.UserID, userID); err != nil {
		return err
	}
	var removed int64
	if err := accessUseCase.KeepFullAccess(txCtx, repo, func() (changeErr error) {
		if removed, changeErr = repo.RemoveAccessGroupMember(txCtx, postgres.RemoveAccessGroupMemberParams{GroupID: groupID, UserID: userID}); changeErr != nil {
			return platformErr(changeErr, "Failed to remove the member")
		}
		return nil
	}); err != nil {
		return err
	}
	if removed > 0 {
		if err := u.log(txCtx, repo, s, "member.remove", groupID, userID, "user", "", "", scopePlatform, uuid.Nil); err != nil {
			return err
		}
	}
	if err := uow.Save(); err != nil {
		return platformErr(err, "Failed to save the member")
	}
	return nil
}

// ListGroupGrants lists the grants of a group. A reason is a free text about people: only for who reads personal data.
func (u *Groups) ListGroupGrants(ctx context.Context, groupID uuid.UUID) ([]Grant, error) {
	s, err := caller(ctx)
	if err != nil {
		return nil, err
	}
	access, err := u.rights.Access(ctx, s.UserID, rights.All())
	if err != nil {
		return nil, platformErr(err, "Failed to check the access")
	}
	personal := access.Active.Has(rights.UsersPersonal)
	if _, err := u.repo.GetAccessGroup(ctx, groupID); err != nil {
		return nil, notFoundOr(err, "Failed to read the access group")
	}
	rows, err := u.repo.ListAccessGroupGrants(ctx, groupID)
	if err != nil {
		return nil, platformErr(err, "Failed to list the grants of the group")
	}
	out := make([]Grant, len(rows))
	for i, r := range rows {
		out[i] = Grant{ID: r.ID, Scope: r.ScopeType, EventID: idPtr(r.EventID), ModuleID: idPtr(r.ModuleID), Role: r.RoleKey,
			RoleName: r.RoleName, ObjectName: r.ObjectName, GrantedBy: idPtr(r.GrantedBy), GrantedAt: r.GrantedAt,
			ExpiresAt: timePtr(r.ExpiresAt)}
		if personal {
			out[i].Reason = r.Reason
		}
	}
	return out, nil
}

// requireManageable refuses a caller who does not hold everything the person holds.
func (u *Groups) requireManageable(ctx context.Context, actor, userID uuid.UUID) error {
	ok, err := u.accounts.MayManage(ctx, actor, userID)
	if errors.Is(err, secondFactorModel.ErrSecondFactorNeeded.Err()) {
		return err
	}
	if err != nil {
		return platformErr(err, "Failed to check the access")
	}
	if !ok {
		return accessGroupModel.ErrNotHeld.Err()
	}
	return nil
}

// lockEventUser serialises the grant of staff access to a person at an event with their approval as a participant.
func (u *Groups) lockEventUser(ctx context.Context, repo Repository, eventID, userID uuid.UUID) error {
	if err := repo.LockEventUserAccess(ctx, postgres.LockEventUserAccessParams{EventID: eventID, UserID: userID}); err != nil {
		return platformErr(err, "Failed to lock the person at the event")
	}
	return nil
}

// requireHoldsGroup is the rule of AddMember for a change of the group itself: the caller could grant everything the
// group holds, so nobody strips or renames what somebody with more rights is given through it.
func (u *Groups) requireHoldsGroup(ctx context.Context, repo Repository, actor, groupID uuid.UUID) error {
	held, err := repo.ListLiveAccessGroupGrants(ctx, groupID)
	if err != nil {
		return platformErr(err, "Failed to read the grants of the group")
	}
	for _, g := range held {
		if err := u.requireHolds(ctx, repo, actor, g); err != nil {
			return err
		}
	}
	return nil
}

// requireHolds is the delegation rule: the caller holds every right of the role on the object it is given for.
func (u *Groups) requireHolds(ctx context.Context, repo Repository, actor uuid.UUID, g postgres.ListLiveAccessGroupGrantsRow) error {
	role, err := repo.GetAccessRole(ctx, g.RoleKey)
	if errors.Is(err, pgx.ErrNoRows) {
		return accessGroupModel.ErrNotHeld.Err()
	}
	if err != nil {
		return platformErr(err, "Failed to read the role")
	}
	on := rights.All()
	switch {
	case g.ExerciseID.Valid:
		on = rights.Module(g.ExerciseID.UUID, g.EventID.UUID)
	case g.EventID.Valid:
		on = rights.Event(g.EventID.UUID)
	}
	ok, err := u.rights.Covers(ctx, actor, rights.RoleSet(role.Builtin, role.Rights), on)
	if err != nil {
		return err
	}
	if !ok {
		return accessGroupModel.ErrNotHeld.Err()
	}
	return nil
}

// log writes one row of the grant journal in the transaction of the change.
func (u *Groups) log(ctx context.Context, repo Repository, actor subject, action string, groupID, subjectID uuid.UUID, subjectType, role, reason string, scope string, eventID uuid.UUID) error {
	arg := postgres.InsertAccessGroupLogParams{
		ActorID:     nullID(actor.UserID),
		Action:      action,
		ScopeType:   string(scope),
		SubjectType: subjectType,
		SubjectID:   nullID(subjectID),
		GroupID:     nullID(groupID),
		RoleKey:     role,
		Reason:      reason,
	}
	if eventID != uuid.Nil {
		arg.EventID = nullID(eventID)
	}
	if err := repo.InsertAccessGroupLog(ctx, arg); err != nil {
		return platformErr(err, "Failed to write the access journal")
	}
	return nil
}
