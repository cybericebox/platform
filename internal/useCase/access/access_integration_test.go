package access_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/backend/internal/authz/rights"
	"github.com/cybericebox/backend/internal/delivery/repository/eventRepo"
	"github.com/cybericebox/backend/internal/delivery/repository/postgres"
	accessRoleModel "github.com/cybericebox/backend/internal/model/accessRole"
	eventModel "github.com/cybericebox/backend/internal/model/event"
	"github.com/cybericebox/backend/internal/model/rbac"
	secondFactorModel "github.com/cybericebox/backend/internal/model/secondFactor"
	"github.com/cybericebox/backend/internal/testhelpers"
	"github.com/cybericebox/backend/internal/useCase/access"
)

type factors map[uuid.UUID]bool

func (f factors) HasSecondFactor(_ context.Context, id uuid.UUID) (bool, error) { return !f[id], nil }

type fixture struct {
	t        *testing.T
	db       *testhelpers.TestDB
	uc       *access.Roles
	noFactor factors
}

func setup(t *testing.T) *fixture {
	db := testhelpers.SetupTestDB(t)
	noFactor := factors{}
	return &fixture{t: t, db: db, noFactor: noFactor,
		uc: access.New(db.Queries, postgres.NewUnitOfWorker[access.Repository](postgres.NewUoWFactory(db.Pool)), noFactor, nil)}
}

func (f *fixture) exec(sql string, args ...any) {
	f.t.Helper()
	_, err := f.db.Pool.Exec(context.Background(), sql, args...)
	require.NoError(f.t, err)
}

func (f *fixture) user(email string) uuid.UUID {
	id := uuid.Must(uuid.NewV7())
	f.exec(`INSERT INTO users (id, email, role, status, created_at, updated_at) VALUES ($1, $2, 'user', 'active', now(), now())`, id, email)
	return id
}

// holder is a person with a role on everything, through the grant table (as the new API gives it).
func (f *fixture) holder(email, role string) uuid.UUID {
	id := f.user(email)
	f.exec(`INSERT INTO access_grants (subject_id, role_key) VALUES ($1, $2)`, id, role)
	return id
}

func (f *fixture) event() uuid.UUID {
	f.t.Helper()
	id := uuid.Must(uuid.NewV7())
	starts := time.Now().Add(24 * time.Hour)
	e, err := eventModel.NewEvent("t"+id.String()[30:], "Event", starts, starts.Add(48*time.Hour), f.user("maker-"+id.String()+"@test.test"), time.Now())
	require.NoError(f.t, err)
	created, err := eventRepo.New(f.db.Queries).Create(context.Background(), e)
	require.NoError(f.t, err)
	return created.ID
}

func as(id uuid.UUID) context.Context {
	return rbac.ContextWithCurrentUserSession(context.Background(), rbac.Claims{UserID: id, Role: rbac.RoleUser})
}

func is(t *testing.T, err error, want error) {
	t.Helper()
	require.Truef(t, errors.Is(err, want), "got %v, want %v", err, want)
}

func TestRolesAreComposedWithinWhatOneHolds(t *testing.T) {
	f := setup(t)
	root := f.holder("root@test.test", rights.RoleFullAccess)
	support := f.holder("support@test.test", rights.RoleSupport)
	in := access.RoleInput{Name: "Desk", Kind: rights.KindPlatform, Rights: []rights.Right{rights.UsersView, rights.UsersInvite}}

	_, err := f.uc.CreateAccessRole(as(support), uuid.Nil, in)
	is(t, err, accessRoleModel.ErrNotAllowed.Err())

	role, err := f.uc.CreateAccessRole(as(root), uuid.Nil, in)
	require.NoError(t, err)
	require.Equal(t, []rights.Right{rights.UsersView, rights.UsersInvite}, role.Rights)
	_, err = f.uc.CreateAccessRole(as(root), uuid.Nil, in)
	is(t, err, accessRoleModel.ErrRoleNameTaken.Err())
	_, err = f.uc.CreateAccessRole(as(root), uuid.Nil, access.RoleInput{Name: "Bad", Kind: rights.KindPlatform, Rights: []rights.Right{rights.UsersInvite}})
	is(t, err, accessRoleModel.ErrRoleRightsInvalid.Err())
	is(t, f.uc.DeleteAccessRole(as(root), uuid.Nil, rights.RoleSupport+"x"), accessRoleModel.ErrRoleNotFound.Err())
	_, err = f.uc.UpdateAccessRole(as(root), uuid.Nil, rights.RoleFullAccess, in)
	is(t, err, accessRoleModel.ErrRoleFixed.Err())

	// Nobody edits a role they hold.
	f.exec(`INSERT INTO access_grants (subject_id, role_key) VALUES ($1, $2)`, root, role.Key)
	_, err = f.uc.UpdateAccessRole(as(root), uuid.Nil, role.Key, in)
	is(t, err, accessRoleModel.ErrOwnRights.Err())
	f.exec(`DELETE FROM access_grants WHERE role_key = $1`, role.Key)

	changed, err := f.uc.UpdateAccessRole(as(root), uuid.Nil, role.Key, access.RoleInput{Name: "Desk 2", Rights: []rights.Right{rights.UsersView, rights.UsersStatus}})
	require.NoError(t, err)
	require.Equal(t, []rights.Right{rights.UsersView, rights.UsersStatus}, changed.Rights)
	require.NoError(t, f.uc.DeleteAccessRole(as(root), uuid.Nil, role.Key))
}

func TestAnOwnerComposesRolesOfTheirEventOnly(t *testing.T) {
	f := setup(t)
	event, other := f.event(), f.event()
	owner := f.user("owner@test.test")
	f.exec(`INSERT INTO event_access_grants (event_id, subject_id, role_key) VALUES ($1, $2, 'event_owner')`, event, owner)
	in := access.RoleInput{Name: "Gate", Rights: []rights.Right{rights.EventSee, rights.EventOpen, rights.EventParticipantsView}}

	role, err := f.uc.CreateAccessRole(as(owner), event, in)
	require.NoError(t, err)
	require.Equal(t, rights.KindEvent, role.Kind)
	_, err = f.uc.CreateAccessRole(as(owner), other, in)
	is(t, err, accessRoleModel.ErrNotAllowed.Err())
	// What is not held is not put into a role: creating events belongs to the platform.
	_, err = f.uc.CreateAccessRole(as(owner), event, access.RoleInput{Name: "Del", Rights: []rights.Right{rights.EventSee, rights.EventDelete}})
	is(t, err, accessRoleModel.ErrNotHeld.Err())

	// The role is given at its event only, and a juror is appointed by the owner without any exception.
	person := f.user("person@test.test")
	_, err = f.uc.GrantAccessRole(as(owner), access.Object{EventID: event}, access.GrantInput{SubjectType: "user", SubjectID: person, Role: role.Key})
	require.NoError(t, err)
	_, err = f.uc.GrantAccessRole(as(owner), access.Object{EventID: event}, access.GrantInput{SubjectType: "user", SubjectID: person, Role: rights.RoleEventJury})
	require.NoError(t, err)
	_, err = f.uc.GrantAccessRole(as(owner), access.Object{EventID: other}, access.GrantInput{SubjectType: "user", SubjectID: person, Role: role.Key})
	is(t, err, accessRoleModel.ErrNotAllowed.Err())
	is(t, f.uc.DeleteAccessRole(as(owner), event, role.Key), accessRoleModel.ErrRoleInUse.Err())

	for _, refused := range []struct {
		subject uuid.UUID
		role    string
		want    error
	}{
		{owner, rights.RoleEventJury, accessRoleModel.ErrOwnRights.Err()},
		{person, rights.RoleEventOwner, accessRoleModel.ErrRoleNotForObject.Err()},
		{person, rights.RoleSupport, accessRoleModel.ErrRoleNotForObject.Err()},
		{person, rights.RoleEventModerator, accessRoleModel.ErrRoleSetElsewhere.Err()},
	} {
		_, err = f.uc.GrantAccessRole(as(owner), access.Object{EventID: event}, access.GrantInput{SubjectType: "user", SubjectID: refused.subject, Role: refused.role})
		is(t, err, refused.want)
	}

	past := time.Now().Add(-time.Hour)
	_, err = f.uc.GrantAccessRole(as(owner), access.Object{EventID: event}, access.GrantInput{SubjectType: "user", SubjectID: person, Role: rights.RoleEventTeams, ExpiresAt: &past})
	is(t, err, accessRoleModel.ErrExpiryInvalid.Err())

	// The person gives up a role they hold; the owner never does.
	mine, err := f.uc.MyRights(as(person))
	require.NoError(t, err)
	require.Len(t, mine.Own, 2)
	require.Contains(t, mine.Events[event].Active, rights.EventOpen)
	require.NoError(t, f.uc.LeaveAccessGrant(as(person), mine.Own[0].ID))
	ownerMine, err := f.uc.MyRights(as(owner))
	require.NoError(t, err)
	is(t, f.uc.LeaveAccessGrant(as(owner), ownerMine.Own[0].ID), accessRoleModel.ErrRoleNotForObject.Err())
}

func TestSomebodyAlwaysHoldsFullAccess(t *testing.T) {
	f := setup(t)
	first := f.holder("first@test.test", rights.RoleFullAccess)
	second := f.user("second@test.test")
	f.exec(`INSERT INTO access_groups (id, name) VALUES ('00000000-0000-7000-8000-00000000f010', 'Keys')`)
	f.exec(`INSERT INTO access_group_members (group_id, user_id) VALUES ('00000000-0000-7000-8000-00000000f010', $1)`, second)
	group := uuid.FromStringOrNil("00000000-0000-7000-8000-00000000f010")

	mine, err := f.uc.MyRights(as(first))
	require.NoError(t, err)
	is(t, f.uc.LeaveAccessGrant(as(first), mine.Own[0].ID), accessRoleModel.ErrLastFullAccess.Err())

	id, err := f.uc.GrantAccessRole(as(first), access.Object{}, access.GrantInput{SubjectType: "group", SubjectID: group, Role: rights.RoleFullAccess})
	require.NoError(t, err)
	// Two holders: one may leave; then the group is the last one and stays.
	require.NoError(t, f.uc.LeaveAccessGrant(as(first), mine.Own[0].ID))
	_, err = f.uc.ListAccessGrants(as(first), access.Object{})
	is(t, err, accessRoleModel.ErrNotAllowed.Err())
	// The member cannot touch the grant of their own group.
	is(t, f.uc.RevokeAccessGrant(as(second), access.Object{}, id), accessRoleModel.ErrOwnRights.Err())
}

func TestRightsThatNeedASecondFactorSleep(t *testing.T) {
	f := setup(t)
	root := f.holder("root2@test.test", rights.RoleFullAccess)
	f.noFactor[root] = true
	_, err := f.uc.ListAccessRoles(as(root), uuid.Nil)
	require.NoError(t, err, "looking needs no factor")
	_, err = f.uc.CreateAccessRole(as(root), uuid.Nil, access.RoleInput{Name: "X", Kind: rights.KindPlatform, Rights: []rights.Right{rights.UsersView}})
	is(t, err, secondFactorModel.ErrSecondFactorNeeded.Err())
	mine, err := f.uc.MyRights(as(root))
	require.NoError(t, err)
	require.Contains(t, mine.All.Inactive, rights.RolesManage)
	require.Contains(t, mine.All.Active, rights.RolesView)
}

func TestModuleRolesAreGivenByTheModuleOwner(t *testing.T) {
	f := setup(t)
	module := uuid.Must(uuid.NewV7())
	f.exec(`INSERT INTO exercises (id, name, created_at, updated_at) VALUES ($1, 'm', now(), now())`, module)
	keeper, person := f.user("keeper@test.test"), f.user("reader@test.test")
	f.exec(`INSERT INTO module_access_grants (exercise_id, subject_id, role_key) VALUES ($1, $2, 'module_owner')`, module, keeper)
	on := access.Object{ModuleID: module}
	_, err := f.uc.GrantAccessRole(as(person), on, access.GrantInput{SubjectType: "user", SubjectID: keeper, Role: rights.RoleModuleUses})
	is(t, err, accessRoleModel.ErrNotAllowed.Err())
	id, err := f.uc.GrantAccessRole(as(keeper), on, access.GrantInput{SubjectType: "user", SubjectID: person, Role: rights.RoleModuleReads})
	require.NoError(t, err)
	// Export with secrets is not the owner's, so a role that holds it is not theirs to give: the catalog owner is not a
	// role of one module.
	_, err = f.uc.GrantAccessRole(as(keeper), on, access.GrantInput{SubjectType: "user", SubjectID: person, Role: rights.RoleCatalogManager})
	is(t, err, accessRoleModel.ErrRoleNotForObject.Err())
	mine, err := f.uc.MyRights(as(person))
	require.NoError(t, err)
	require.Contains(t, mine.Modules[module].Active, rights.ModuleOpenFull)
	require.NotContains(t, mine.Modules[module].Active, rights.ModuleFlagsView)
	require.NoError(t, f.uc.RevokeAccessGrant(as(keeper), on, id))
}
