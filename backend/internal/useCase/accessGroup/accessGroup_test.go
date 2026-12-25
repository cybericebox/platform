package accessGroup_test

import (
	"context"
	"errors"
	"slices"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	accessGroupModel "github.com/cybericebox/platform/backend/internal/model/accessGroup"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	"github.com/cybericebox/platform/backend/internal/useCase/accessGroup"
	errpkg "github.com/cybericebox/platform/backend/pkg/err"
)

var clock = time.Date(2026, 11, 28, 12, 0, 0, 0, time.UTC)

func id() uuid.UUID { return uuid.Must(uuid.NewV4()) }

// fakeRepo is an in-memory Repository; a transaction hands out the repository itself (no rollback of writes).
type fakeRepo struct {
	groups       map[uuid.UUID]*postgres.GetAccessGroupRow
	members      map[uuid.UUID][]uuid.UUID
	grants       []postgres.ListAccessGroupGrantsRow
	moduleGrants []postgres.ListLiveAccessGroupGrantsRow
	users        map[uuid.UUID]string
	participants map[[2]uuid.UUID]bool
	logs         []postgres.InsertAccessGroupLogParams
	calls        []string // "lock" for each person lock, "read" for each participation read, in order
	locks        [][2]uuid.UUID
}

func (f *fakeRepo) LockFullAccess(context.Context) error { return nil }

func (f *fakeRepo) PermanentFullAccessExists(context.Context) (bool, error) { return false, nil }

func newRepo() *fakeRepo {
	return &fakeRepo{groups: map[uuid.UUID]*postgres.GetAccessGroupRow{}, members: map[uuid.UUID][]uuid.UUID{},
		users: map[uuid.UUID]string{}, participants: map[[2]uuid.UUID]bool{}}
}

func (f *fakeRepo) addGroup(archived bool) uuid.UUID {
	g := id()
	row := &postgres.GetAccessGroupRow{ID: g, Name: "g"}
	if archived {
		row.ArchivedAt = pgtype.Timestamptz{Time: clock, Valid: true}
	}
	f.groups[g] = row
	return g
}

func (f *fakeRepo) CreateAccessGroup(_ context.Context, a postgres.CreateAccessGroupParams) (postgres.CreateAccessGroupRow, error) {
	g := id()
	f.groups[g] = &postgres.GetAccessGroupRow{ID: g, Name: a.Name, Description: a.Description}
	return postgres.CreateAccessGroupRow{ID: g, Name: a.Name, Description: a.Description, CreatedBy: a.CreatedBy}, nil
}
func (f *fakeRepo) GetAccessGroup(_ context.Context, g uuid.UUID) (postgres.GetAccessGroupRow, error) {
	row, ok := f.groups[g]
	if !ok {
		return postgres.GetAccessGroupRow{}, pgx.ErrNoRows
	}
	out := *row
	out.MemberCount = int64(len(f.members[g]))
	return out, nil
}
func (f *fakeRepo) LockAccessGroup(_ context.Context, g uuid.UUID) (postgres.LockAccessGroupRow, error) {
	row, ok := f.groups[g]
	if !ok {
		return postgres.LockAccessGroupRow{}, pgx.ErrNoRows
	}
	return postgres.LockAccessGroupRow{ID: g, ArchivedAt: row.ArchivedAt}, nil
}
func (f *fakeRepo) ListAccessGroups(_ context.Context, a postgres.ListAccessGroupsParams) ([]postgres.ListAccessGroupsRow, error) {
	var out []postgres.ListAccessGroupsRow
	for g := range f.groups {
		if len(a.MemberIds) > 0 && !slices.ContainsFunc(a.MemberIds, func(m uuid.UUID) bool { return slices.Contains(f.members[g], m) }) {
			continue
		}
		out = append(out, postgres.ListAccessGroupsRow{ID: g, Roles: []string{rights.RoleObserver}})
	}
	return out, nil
}
func (f *fakeRepo) UpdateAccessGroup(_ context.Context, a postgres.UpdateAccessGroupParams) (postgres.UpdateAccessGroupRow, error) {
	f.groups[a.ID].Name = a.Name
	return postgres.UpdateAccessGroupRow{ID: a.ID, Name: a.Name, Description: a.Description}, nil
}
func (f *fakeRepo) ArchiveAccessGroup(_ context.Context, g uuid.UUID) (int64, error) {
	f.groups[g].ArchivedAt = pgtype.Timestamptz{Time: clock, Valid: true}
	return 1, nil
}
func (f *fakeRepo) ListAccessGroupMembers(_ context.Context, g uuid.UUID) ([]postgres.ListAccessGroupMembersRow, error) {
	var out []postgres.ListAccessGroupMembersRow
	for _, u := range f.members[g] {
		out = append(out, postgres.ListAccessGroupMembersRow{UserID: u, Email: "x@test.test"})
	}
	return out, nil
}
func (f *fakeRepo) IsAccessGroupMember(_ context.Context, a postgres.IsAccessGroupMemberParams) (bool, error) {
	return slices.Contains(f.members[a.GroupID], a.UserID), nil
}
func (f *fakeRepo) AddAccessGroupMember(_ context.Context, a postgres.AddAccessGroupMemberParams) (int64, error) {
	if slices.Contains(f.members[a.GroupID], a.UserID) {
		return 0, nil
	}
	f.members[a.GroupID] = append(f.members[a.GroupID], a.UserID)
	return 1, nil
}
func (f *fakeRepo) RemoveAccessGroupMember(_ context.Context, a postgres.RemoveAccessGroupMemberParams) (int64, error) {
	before := len(f.members[a.GroupID])
	f.members[a.GroupID] = slices.DeleteFunc(f.members[a.GroupID], func(u uuid.UUID) bool { return u == a.UserID })
	return int64(before - len(f.members[a.GroupID])), nil
}
func (f *fakeRepo) ListAccessGroupGrants(_ context.Context, g uuid.UUID) ([]postgres.ListAccessGroupGrantsRow, error) {
	return f.grants, nil
}
func (f *fakeRepo) GetAccessRole(_ context.Context, key string) (postgres.GetAccessRoleRow, error) {
	for _, r := range rights.ReadyRoles() {
		if r.Key != key {
			continue
		}
		row := postgres.GetAccessRoleRow{Key: r.Key, Builtin: r.Builtin}
		for _, name := range r.Rights {
			row.Rights = append(row.Rights, string(name))
		}
		return row, nil
	}
	return postgres.GetAccessRoleRow{}, pgx.ErrNoRows
}
func (f *fakeRepo) ListLiveAccessGroupGrants(context.Context, uuid.UUID) ([]postgres.ListLiveAccessGroupGrantsRow, error) {
	out := slices.Clone(f.moduleGrants)
	for _, g := range f.grants {
		out = append(out, postgres.ListLiveAccessGroupGrantsRow{EventID: g.EventID, RoleKey: g.RoleKey})
	}
	return out, nil
}
func (f *fakeRepo) IsApprovedParticipant(_ context.Context, a postgres.IsApprovedParticipantParams) (bool, error) {
	f.calls = append(f.calls, "read")
	return f.participants[[2]uuid.UUID{a.EventID, a.UserID}], nil
}
func (f *fakeRepo) AccessActiveUser(_ context.Context, u uuid.UUID) (uuid.UUID, error) {
	if _, ok := f.users[u]; !ok {
		return uuid.Nil, pgx.ErrNoRows
	}
	return u, nil
}
func (f *fakeRepo) LockEventUserAccess(_ context.Context, a postgres.LockEventUserAccessParams) error {
	f.calls = append(f.calls, "lock")
	f.locks = append(f.locks, [2]uuid.UUID{a.EventID, a.UserID})
	return nil
}
func (f *fakeRepo) InsertAccessGroupLog(_ context.Context, a postgres.InsertAccessGroupLogParams) error {
	f.logs = append(f.logs, a)
	return nil
}

type fakeUoW struct{ saved, restored int }

func (u *fakeUoW) Save() error    { u.saved++; return nil }
func (u *fakeUoW) Restore() error { u.restored++; return nil }

type fakeWorker struct {
	repo *fakeRepo
	uow  *fakeUoW
}

func (w fakeWorker) UnitOfWork(ctx context.Context) (context.Context, accessGroup.Repository, postgres.UoW, error) {
	return ctx, w.repo, w.uow, nil
}

type harness struct {
	repo   *fakeRepo
	uow    *fakeUoW
	uc     *accessGroup.Groups
	caller uuid.UUID
}

// held is the roles of the caller: one on everything and, optionally, some at events.
type held struct {
	platform string
	events   map[uuid.UUID]string
}

func (h held) Grants(context.Context, uuid.UUID) (rights.Grants, error) {
	of := func(key string) []rights.Grant {
		for _, r := range rights.ReadyRoles() {
			if r.Key == key {
				return []rights.Grant{{Role: r.Key, Full: r.Builtin, Rights: r.Rights}}
			}
		}
		return nil
	}
	out := rights.Grants{All: of(h.platform), Events: map[uuid.UUID][]rights.Grant{}}
	for e, key := range h.events {
		out.Events[e] = of(key)
	}
	return out, nil
}

// records reads what a person was given from the role the fake repo names for them.
type records struct{ repo *fakeRepo }

func (r records) RecordGrants(_ context.Context, userID uuid.UUID) (rights.Grants, error) {
	return held{platform: r.repo.users[userID]}.Grants(context.Background(), userID)
}

func (records) RoleSet(context.Context, string) (rights.Set, bool, error) { return nil, false, nil }

// setup builds the use case for a caller who holds the platform role (and, optionally, roles at an event).
func setup(role string, atEvent map[uuid.UUID]string) (*harness, context.Context) {
	repo, uow := newRepo(), &fakeUoW{}
	h := &harness{repo: repo, uow: uow, caller: id()}
	checker := rights.NewChecker(held{platform: role, events: atEvent}, rights.FactorsOff, func() time.Time { return clock })
	h.uc = accessGroup.New(repo, fakeWorker{repo, uow}, checker, records{repo}, func() time.Time { return clock })
	ctx := rbac.ContextWithCurrentUserSession(context.Background(), rbac.Claims{UserID: h.caller, Role: rbac.RoleSuperAdmin, AccessVersion: 1})
	return h, ctx
}

func isErr(t *testing.T, err error, want errpkg.ErrorCreator) {
	t.Helper()
	require.Error(t, err)
	assert.ErrorIs(t, err, want.Err())
}

func TestCreateGroupValidatesAndJournals(t *testing.T) {
	h, ctx := setup(rights.RoleFullAccess, nil)
	_, err := h.uc.CreateGroup(ctx, "   ", "")
	isErr(t, err, accessGroupModel.ErrGroupNameInvalid)
	_, err = h.uc.CreateGroup(ctx, string(make([]rune, 121)), "")
	isErr(t, err, accessGroupModel.ErrGroupNameInvalid)

	g, err := h.uc.CreateGroup(ctx, "  Jury ", " panel ")
	require.NoError(t, err)
	assert.Equal(t, "Jury", g.Name)
	assert.Equal(t, 1, h.uow.saved)
	require.Len(t, h.repo.logs, 1)
	assert.Equal(t, "group.create", h.repo.logs[0].Action)
	assert.Equal(t, h.caller, h.repo.logs[0].ActorID.UUID)
}

func TestNobodyChangesAGroupTheyAreIn(t *testing.T) {
	h, ctx := setup(rights.RoleFullAccess, nil)
	g := h.repo.addGroup(false)
	h.repo.members[g] = []uuid.UUID{h.caller}
	other := id()
	h.repo.users[other] = "user"

	_, err := h.uc.UpdateGroup(ctx, g, "new", "")
	isErr(t, err, accessGroupModel.ErrOwnGroup)
	isErr(t, h.uc.ArchiveGroup(ctx, g), accessGroupModel.ErrOwnGroup)
	isErr(t, h.uc.AddMember(ctx, g, other), accessGroupModel.ErrOwnGroup)
	isErr(t, h.uc.RemoveMember(ctx, g, other), accessGroupModel.ErrOwnGroup)
	assert.Zero(t, h.uow.saved)
}

func TestNobodyChangesTheirOwnMembership(t *testing.T) {
	h, ctx := setup(rights.RoleFullAccess, nil)
	g := h.repo.addGroup(false)
	isErr(t, h.uc.AddMember(ctx, g, h.caller), accessGroupModel.ErrOwnMembership)
	isErr(t, h.uc.RemoveMember(ctx, g, h.caller), accessGroupModel.ErrOwnMembership)
}

func TestAddMemberChecksPersonAndArchive(t *testing.T) {
	h, ctx := setup(rights.RoleFullAccess, nil)
	g := h.repo.addGroup(false)
	isErr(t, h.uc.AddMember(ctx, g, id()), accessGroupModel.ErrMemberNotFound)
	isErr(t, h.uc.AddMember(ctx, id(), id()), accessGroupModel.ErrGroupNotFound)
	archived := h.repo.addGroup(true)
	user := id()
	h.repo.users[user] = "user"
	isErr(t, h.uc.AddMember(ctx, archived, user), accessGroupModel.ErrGroupArchived)

	require.NoError(t, h.uc.AddMember(ctx, g, user))
	require.NoError(t, h.uc.AddMember(ctx, g, user)) // again: nothing changes, nothing is journalled twice
	assert.Equal(t, []uuid.UUID{user}, h.repo.members[g])
	require.Len(t, h.repo.logs, 1)
	assert.Equal(t, "member.add", h.repo.logs[0].Action)
}

func TestAddMemberNeedsEverythingTheGroupHolds(t *testing.T) {
	// The group holds the sysadmin role; an admin does not hold the infrastructure keys, a super admin holds all.
	user := id()
	for _, role := range []string{rights.RoleAdministrator, rights.RoleFullAccess} {
		h, ctx := setup(role, nil)
		g := h.repo.addGroup(false)
		h.repo.users[user] = "user"
		h.repo.grants = []postgres.ListAccessGroupGrantsRow{{ID: id(), ScopeType: "platform", RoleKey: rights.RoleInfrastructure}}
		err := h.uc.AddMember(ctx, g, user)
		if role == rights.RoleFullAccess {
			require.NoError(t, err)
			assert.Equal(t, []uuid.UUID{user}, h.repo.members[g])
		} else {
			isErr(t, err, accessGroupModel.ErrNotHeld)
			assert.Empty(t, h.repo.members[g])
		}
	}
}

// A module given to the group is given to everybody who joins it.
func TestAddMemberNeedsTheRightsOfTheModuleGrants(t *testing.T) {
	module, user := id(), id()
	for role, allowed := range map[string]bool{rights.RoleAdministrator: true, rights.RoleObserver: false} {
		h, ctx := setup(role, nil)
		g := h.repo.addGroup(false)
		h.repo.users[user] = "user"
		h.repo.moduleGrants = []postgres.ListLiveAccessGroupGrantsRow{{ExerciseID: uuid.NullUUID{UUID: module, Valid: true}, RoleKey: rights.RoleModuleAuthor}}
		err := h.uc.AddMember(ctx, g, user)
		if allowed {
			require.NoError(t, err, role)
			continue
		}
		isErr(t, err, accessGroupModel.ErrNotHeld)
	}
}

func TestAddMemberRefusesAnApprovedParticipantOfAnEventTheGroupHolds(t *testing.T) {
	event, user := id(), id()
	h, ctx := setup(rights.RoleFullAccess, nil)
	g := h.repo.addGroup(false)
	h.repo.users[user] = "user"
	h.repo.grants = []postgres.ListAccessGroupGrantsRow{{ID: id(), ScopeType: "event", EventID: uuid.NullUUID{UUID: event, Valid: true}, RoleKey: rights.RoleEventObserver}}
	h.repo.participants[[2]uuid.UUID{event, user}] = true
	isErr(t, h.uc.AddMember(ctx, g, user), accessGroupModel.ErrParticipantConflict)
	assert.Empty(t, h.repo.members[g])
}

func TestGetGroupShowsMembersOnlyToAGroupManager(t *testing.T) {
	user := id()
	for role, wantMembers := range map[string]bool{rights.RoleFullAccess: true, rights.RoleAdministrator: true, rights.RoleObserver: false} {
		h, ctx := setup(role, nil)
		g := h.repo.addGroup(false)
		h.repo.members[g] = []uuid.UUID{user}
		view, err := h.uc.GetGroup(ctx, g)
		require.NoError(t, err)
		assert.Equal(t, int64(1), view.MemberCount)
		assert.Equal(t, wantMembers, view.Members != nil, role)
	}
	h, ctx := setup(rights.RoleFullAccess, nil)
	_, err := h.uc.GetGroup(ctx, id())
	isErr(t, err, accessGroupModel.ErrGroupNotFound)
}

func TestListGroupsShowsRolesAndFindsByAPersonOnlyForAGroupManager(t *testing.T) {
	user := id()
	for role, manages := range map[string]bool{rights.RoleFullAccess: true, rights.RoleObserver: false} {
		h, ctx := setup(role, nil)
		with := h.repo.addGroup(false)
		h.repo.addGroup(false)
		h.repo.members[with] = []uuid.UUID{user}

		all, err := h.uc.ListGroups(ctx, accessGroup.Filter{})
		require.NoError(t, err)
		require.Len(t, all, 2)
		assert.Equal(t, manages, all[0].Roles != nil, role)

		found, err := h.uc.ListGroups(ctx, accessGroup.Filter{MemberIDs: []uuid.UUID{user, uuid.Must(uuid.NewV7())}})
		require.NoError(t, err)
		if !manages {
			assert.Empty(t, found, role)
			continue
		}
		require.Len(t, found, 1)
		assert.Equal(t, with, found[0].ID)
	}
}

func TestACallWithoutASessionIsRefused(t *testing.T) {
	h, _ := setup(rights.RoleFullAccess, nil)
	_, err := h.uc.CreateGroup(context.Background(), "x", "")
	require.Error(t, err)
	assert.False(t, errors.Is(err, accessGroupModel.ErrGroupNotFound.Err()))
}

func TestAddMemberOnlyAnAccountTheCallerManages(t *testing.T) {
	target := id()
	// Full access manages everyone; an administrator manages nobody who holds more than they do.
	h, ctx := setup(rights.RoleFullAccess, nil)
	g := h.repo.addGroup(false)
	h.repo.users[target] = "admin"
	require.NoError(t, h.uc.AddMember(ctx, g, target))

	h, ctx = setup(rights.RoleAdministrator, nil)
	g = h.repo.addGroup(false)
	h.repo.users[target] = rights.RoleFullAccess
	isErr(t, h.uc.AddMember(ctx, g, target), accessGroupModel.ErrNotHeld)
	assert.Empty(t, h.repo.members[g])
	h.repo.users[target] = "user"
	require.NoError(t, h.uc.AddMember(ctx, g, target))
}

func ctxAs(role rbac.Role) context.Context {
	return rbac.ContextWithCurrentUserSession(context.Background(), rbac.Claims{UserID: id(), Role: role, AccessVersion: 1})
}

func TestAddMemberLocksThePersonAtEveryEventBeforeReadingTheParticipation(t *testing.T) {
	e1, e2, user := id(), id(), id()
	h, ctx := setup(rights.RoleFullAccess, nil)
	g := h.repo.addGroup(false)
	h.repo.users[user] = "user"
	h.repo.grants = []postgres.ListAccessGroupGrantsRow{
		{ID: id(), ScopeType: "event", EventID: uuid.NullUUID{UUID: e1, Valid: true}, RoleKey: rights.RoleEventObserver},
		{ID: id(), ScopeType: "event", EventID: uuid.NullUUID{UUID: e2, Valid: true}, RoleKey: rights.RoleEventModerator},
	}
	require.NoError(t, h.uc.AddMember(ctx, g, user))
	require.Len(t, h.repo.locks, 2)
	assert.ElementsMatch(t, [][2]uuid.UUID{{e1, user}, {e2, user}}, h.repo.locks)
	assert.Equal(t, []string{"lock", "lock", "read", "read"}, h.repo.calls)
}

func TestRemoveMemberNeedsEverythingThePersonHolds(t *testing.T) {
	h, ctx := setup(rights.RoleAdministrator, nil)
	g := h.repo.addGroup(false)
	boss, plain := id(), id()
	h.repo.users[boss], h.repo.users[plain] = rights.RoleFullAccess, "user"
	h.repo.members[g] = []uuid.UUID{boss, plain}

	isErr(t, h.uc.RemoveMember(ctx, g, boss), accessGroupModel.ErrNotHeld)
	assert.Contains(t, h.repo.members[g], boss)
	require.NoError(t, h.uc.RemoveMember(ctx, g, plain))

	top, topCtx := setup(rights.RoleFullAccess, nil)
	g2 := top.repo.addGroup(false)
	top.repo.users[boss] = rights.RoleFullAccess
	top.repo.members[g2] = []uuid.UUID{boss}
	require.NoError(t, top.uc.RemoveMember(topCtx, g2, boss))
}

func TestUpdateAndArchiveNeedEverythingTheGroupHolds(t *testing.T) {
	// The group holds the sysadmin role; an admin does not hold the infrastructure keys.
	h, _ := setup(rights.RoleAdministrator, nil)
	g := h.repo.addGroup(false)
	h.repo.grants = []postgres.ListAccessGroupGrantsRow{{ID: id(), ScopeType: "platform", RoleKey: rights.RoleInfrastructure}}
	admin := ctxAs(rbac.RoleAdmin)
	_, err := h.uc.UpdateGroup(admin, g, "renamed", "")
	isErr(t, err, accessGroupModel.ErrNotHeld)
	isErr(t, h.uc.ArchiveGroup(admin, g), accessGroupModel.ErrNotHeld)
	assert.Zero(t, h.uow.saved)

	top, _ := setup(rights.RoleFullAccess, nil)
	g2 := top.repo.addGroup(false)
	top.repo.grants = h.repo.grants
	_, err = top.uc.UpdateGroup(ctxAs(rbac.RoleSuperAdmin), g2, "renamed", "")
	require.NoError(t, err)
	require.NoError(t, top.uc.ArchiveGroup(ctxAs(rbac.RoleSuperAdmin), g2))
}

// A reason of a grant of a group is shown to who reads personal data only.
func TestGroupGrantReasonsArePersonalData(t *testing.T) {
	for role, want := range map[string]string{rights.RoleFullAccess: "asked by Ann", rights.RoleInfrastructure: ""} {
		h, ctx := setup(role, nil)
		g := h.repo.addGroup(false)
		h.repo.grants = []postgres.ListAccessGroupGrantsRow{{ID: id(), ScopeType: "platform", RoleKey: rights.RoleSupport, Reason: "asked by Ann"}}
		grants, err := h.uc.ListGroupGrants(ctx, g)
		require.NoError(t, err)
		require.Len(t, grants, 1)
		assert.Equal(t, want, grants[0].Reason, role)
	}
}
