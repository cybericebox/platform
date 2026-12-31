package access_test

import (
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	accessRoleModel "github.com/cybericebox/platform/backend/internal/model/accessRole"
	"github.com/cybericebox/platform/backend/internal/useCase/access"
)

// shared is a module with its author, an editor who may give access and an editor who may not.
type shared struct {
	*fixture
	author, delegate, editor, person uuid.UUID
	module                           uuid.UUID
	on                               access.Object
}

func (s *shared) give(by, to uuid.UUID, role string, until *time.Time, share bool) (uuid.UUID, error) {
	return s.uc.GrantAccessRole(as(by), s.on, access.GrantInput{SubjectType: "user", SubjectID: to, Role: role, ExpiresAt: until, MayShare: share})
}

func (s *shared) row(by, subject uuid.UUID, role string) (access.Grant, bool) {
	s.t.Helper()
	grants, err := s.uc.ListAccessGrants(as(by), s.on)
	require.NoError(s.t, err)
	for _, g := range grants {
		require.NotEqual(s.t, rights.RoleModuleShare, g.Role, "the switch is told on the editor row")
		if g.SubjectID == subject && g.Role == role {
			return g, true
		}
	}
	return access.Grant{}, false
}

func (s *shared) shares(subject uuid.UUID) int {
	s.t.Helper()
	var n int
	require.NoError(s.t, s.db.Pool.QueryRow(as(s.author), `SELECT count(*) FROM module_access_grants WHERE subject_id = $1 AND role_key = 'module_share'`, subject).Scan(&n))
	return n
}

func sharedModule(t *testing.T, until *time.Time) *shared {
	f := setup(t)
	s := &shared{fixture: f, author: f.user("author@test.test"), delegate: f.user("delegate@test.test"), editor: f.user("editor@test.test"), person: f.user("person@test.test")}
	s.module = f.module(s.author)
	s.on = access.Object{ModuleID: s.module}
	_, err := s.give(s.author, s.delegate, rights.RoleModuleEditor, until, true)
	require.NoError(t, err)
	_, err = s.give(s.author, s.editor, rights.RoleModuleEditor, nil, false)
	require.NoError(t, err)
	return s
}

func TestWhoMayGiveAccessGivesTheThreeLevels(t *testing.T) {
	s := sharedModule(t, nil)
	for _, role := range []string{rights.RoleModuleUses, rights.RoleModuleReads, rights.RoleModuleEditor} {
		who := s.user(role + "@test.test")
		id, err := s.give(s.delegate, who, role, nil, false)
		require.NoError(t, err, role)
		g, found := s.row(s.author, who, role)
		require.True(t, found)
		require.Equal(t, s.delegate, *g.GrantedBy, "the list tells who gave it")
		require.NoError(t, s.uc.RevokeAccessGrant(as(s.delegate), s.on, id))
	}
	g, found := s.row(s.delegate, s.editor, rights.RoleModuleEditor)
	require.True(t, found)
	require.True(t, g.CanChange && g.CanRemove)
	require.False(t, g.CanShare, "the switch is the author's")
}

// Every way up is closed for who may give access.
func TestWhoMayGiveAccessCannotGoFurther(t *testing.T) {
	s := sharedModule(t, nil)
	other := s.user("other@test.test")
	_, err := s.give(s.author, other, rights.RoleModuleEditor, nil, true)
	require.NoError(t, err)
	refused := func(err error) {
		t.Helper()
		require.Error(t, err)
	}
	// Not «May give access», not «Export», not the author's place.
	_, err = s.give(s.delegate, s.person, rights.RoleModuleEditor, nil, true)
	is(t, err, accessRoleModel.ErrNotAllowed.Err())
	for _, role := range []string{rights.RoleModuleShare, rights.RoleModuleExport, rights.RoleModuleOwner, rights.RoleCatalogManager, rights.RoleModuleAuthor} {
		_, err = s.give(s.delegate, s.person, role, nil, false)
		refused(err)
	}
	require.Zero(t, s.shares(s.person))
	// Neither the author nor another who may give access, by grant or by a change.
	_, err = s.give(s.delegate, other, rights.RoleModuleUses, nil, false)
	is(t, err, accessRoleModel.ErrNotAllowed.Err())
	_, err = s.give(s.delegate, s.author, rights.RoleModuleUses, nil, false)
	is(t, err, accessRoleModel.ErrNotAllowed.Err())
	g, _ := s.row(s.delegate, other, rights.RoleModuleEditor)
	require.False(t, g.CanChange || g.CanRemove)
	_, err = s.uc.UpdateModuleGrant(as(s.delegate), s.module, g.ID, access.GrantPatch{Role: rights.RoleModuleUses})
	is(t, err, accessRoleModel.ErrNotAllowed.Err())
	is(t, s.uc.RevokeAccessGrant(as(s.delegate), s.on, g.ID), accessRoleModel.ErrNotAllowed.Err())
	// Not oneself, and no switching through a change.
	mine, _ := s.row(s.author, s.delegate, rights.RoleModuleEditor)
	_, err = s.uc.UpdateModuleGrant(as(s.delegate), s.module, mine.ID, access.GrantPatch{SetExpiry: true})
	is(t, err, accessRoleModel.ErrOwnRights.Err())
	theirs, _ := s.row(s.author, s.editor, rights.RoleModuleEditor)
	yes := true
	_, err = s.uc.UpdateModuleGrant(as(s.delegate), s.module, theirs.ID, access.GrantPatch{MayShare: &yes})
	is(t, err, accessRoleModel.ErrNotAllowed.Err())
	// Nor the module itself, nor another module.
	is(t, s.uc.SetModuleAuthor(as(s.delegate), s.module, "person@test.test", uuid.Nil), accessRoleModel.ErrNotAllowed.Err())
	foreign := access.Object{ModuleID: s.fixture.module(s.author)}
	_, err = s.uc.GrantAccessRole(as(s.delegate), foreign, access.GrantInput{SubjectType: "user", SubjectID: s.person, Role: rights.RoleModuleUses})
	is(t, err, accessRoleModel.ErrNotAllowed.Err())
	_, err = s.uc.ListAccessGrants(as(s.delegate), foreign)
	is(t, err, accessRoleModel.ErrNotAllowed.Err())
}

// The switch is given by the author alone and is never a role of its own, anywhere.
func TestMayGiveAccessGoesOnlyWithEditing(t *testing.T) {
	s := sharedModule(t, nil)
	root := s.holder("root@test.test", rights.RoleFullAccess)
	_, err := s.give(s.author, s.person, rights.RoleModuleReads, nil, true)
	is(t, err, accessRoleModel.ErrRoleNotForObject.Err())
	_, err = s.give(s.author, s.person, rights.RoleModuleShare, nil, false)
	is(t, err, accessRoleModel.ErrRoleNotForObject.Err())
	_, err = s.uc.GrantAccessRole(as(root), access.Object{}, access.GrantInput{SubjectType: "user", SubjectID: s.person, Role: rights.RoleModuleShare})
	is(t, err, accessRoleModel.ErrRoleNotForObject.Err())

	// Lowering the level takes the switch with it, and it does not come back with the level.
	g, _ := s.row(s.author, s.delegate, rights.RoleModuleEditor)
	require.True(t, g.MayShare)
	lower, err := s.uc.UpdateModuleGrant(as(s.author), s.module, g.ID, access.GrantPatch{Role: rights.RoleModuleReads})
	require.NoError(t, err)
	require.Zero(t, s.shares(s.delegate))
	_, err = s.uc.UpdateModuleGrant(as(s.author), s.module, lower, access.GrantPatch{Role: rights.RoleModuleEditor})
	require.NoError(t, err)
	_, err = s.give(s.delegate, s.person, rights.RoleModuleUses, nil, false)
	is(t, err, accessRoleModel.ErrNotAllowed.Err())

	// Removing the editor grant removes it too.
	g, _ = s.row(s.author, s.delegate, rights.RoleModuleEditor)
	yes := true
	_, err = s.uc.UpdateModuleGrant(as(s.author), s.module, g.ID, access.GrantPatch{MayShare: &yes})
	require.NoError(t, err)
	require.Equal(t, 1, s.shares(s.delegate))
	require.NoError(t, s.uc.RevokeAccessGrant(as(s.author), s.on, g.ID))
	require.Zero(t, s.shares(s.delegate))
}

// What was given stays when the right is taken away.
func TestWhatWasGivenStays(t *testing.T) {
	s := sharedModule(t, nil)
	event := s.event()
	_, err := s.give(s.delegate, s.person, rights.RoleModuleUses, nil, false)
	require.NoError(t, err)
	g, _ := s.row(s.author, s.delegate, rights.RoleModuleEditor)
	no := false
	_, err = s.uc.UpdateModuleGrant(as(s.author), s.module, g.ID, access.GrantPatch{MayShare: &no})
	require.NoError(t, err)
	require.True(t, s.usable(s.module, s.person, event))
	_, err = s.give(s.delegate, s.user("late@test.test"), rights.RoleModuleUses, nil, false)
	is(t, err, accessRoleModel.ErrNotAllowed.Err())
}

func TestAccessIsGivenNoLongerThanOnesOwn(t *testing.T) {
	end := time.Now().Add(48 * time.Hour)
	s := sharedModule(t, &end)
	soon, late := time.Now().Add(time.Hour), time.Now().Add(72*time.Hour)
	_, err := s.give(s.delegate, s.person, rights.RoleModuleUses, nil, false)
	is(t, err, accessRoleModel.ErrExpiryInvalid.Err())
	_, err = s.give(s.delegate, s.person, rights.RoleModuleUses, &late, false)
	is(t, err, accessRoleModel.ErrExpiryInvalid.Err())
	id, err := s.give(s.delegate, s.person, rights.RoleModuleUses, &soon, false)
	require.NoError(t, err)
	_, err = s.uc.UpdateModuleGrant(as(s.delegate), s.module, id, access.GrantPatch{SetExpiry: true})
	is(t, err, accessRoleModel.ErrExpiryInvalid.Err())

	// Their own editing ran out: the switch acts no more.
	s.exec(`UPDATE module_access_grants SET expires_at = now() - interval '1 minute' WHERE subject_id = $1`, s.delegate)
	_, err = s.give(s.delegate, s.user("late@test.test"), rights.RoleModuleUses, &soon, false)
	is(t, err, accessRoleModel.ErrNotAllowed.Err())
	require.Error(t, s.uc.RevokeAccessGrant(as(s.delegate), s.on, id))
}

// Who may give access needs a second factor, as the author does.
func TestMayGiveAccessSleepsWithoutASecondFactor(t *testing.T) {
	s := sharedModule(t, nil)
	s.noFactor[s.delegate] = true
	_, err := s.give(s.delegate, s.person, rights.RoleModuleUses, nil, false)
	require.Error(t, err)
	_, found := s.row(s.author, s.person, rights.RoleModuleUses)
	require.False(t, found)
}

// The list is read by who edits, without addresses and without any control; who only reads or uses sees nothing.
func TestTheListOfAccessIsReadByWhoEdits(t *testing.T) {
	s := sharedModule(t, nil)
	admin, root := s.holder("admin@test.test", rights.RoleAdministrator), s.holder("root@test.test", rights.RoleFullAccess)
	reader, user := s.user("reader@test.test"), s.user("user@test.test")
	_, err := s.give(s.author, reader, rights.RoleModuleReads, nil, false)
	require.NoError(t, err)
	_, err = s.give(s.author, user, rights.RoleModuleUses, nil, false)
	require.NoError(t, err)
	for _, who := range []uuid.UUID{s.editor, admin, root} {
		grants, listErr := s.uc.ListAccessGrants(as(who), s.on)
		require.NoError(t, listErr)
		require.NotEmpty(t, grants)
		for _, g := range grants {
			require.False(t, g.CanChange || g.CanRemove || g.CanShare)
		}
		_, err = s.give(who, s.person, rights.RoleModuleUses, nil, false)
		require.Error(t, err)
	}
	// No addresses for who only reads the list, the administrator and full access included.
	for _, who := range []uuid.UUID{s.editor, admin, root} {
		grants, err := s.uc.ListAccessGrants(as(who), s.on)
		require.NoError(t, err)
		for _, g := range grants {
			require.Empty(t, g.SubjectEmail)
			require.NotContains(t, g.SubjectName+g.GrantedByName, "@")
		}
	}
	for _, who := range []uuid.UUID{reader, user, s.person} {
		_, err = s.uc.ListAccessGrants(as(who), s.on)
		is(t, err, accessRoleModel.ErrNotAllowed.Err())
	}
}

func TestAccessThroughAGroup(t *testing.T) {
	s := sharedModule(t, nil)
	member, group := s.user("member@test.test"), uuid.Must(uuid.NewV7())
	s.exec(`INSERT INTO access_groups (id, name, created_at, updated_at) VALUES ($1, 'team', now(), now())`, group)
	s.exec(`INSERT INTO access_group_members (group_id, user_id) VALUES ($1, $2)`, group, member)
	s.exec(`INSERT INTO module_access_grants (exercise_id, subject_type, subject_id, role_key) VALUES ($1, 'group', $2, 'catalog_editor'), ($1, 'group', $2, 'module_share')`, s.module, group)
	_, err := s.give(member, s.person, rights.RoleModuleUses, nil, false)
	require.NoError(t, err)
	// Their own group is theirs: not changed by them, and another who may give access does not change it either.
	var id uuid.UUID
	require.NoError(t, s.db.Pool.QueryRow(as(member), `SELECT id FROM module_access_grants WHERE subject_id = $1 AND role_key = 'catalog_editor'`, group).Scan(&id))
	is(t, s.uc.RevokeAccessGrant(as(member), s.on, id), accessRoleModel.ErrOwnRights.Err())
	is(t, s.uc.RevokeAccessGrant(as(s.delegate), s.on, id), accessRoleModel.ErrNotAllowed.Err())
}

func TestAnArchivedModuleIsReadOnly(t *testing.T) {
	s := sharedModule(t, nil)
	s.exec(`UPDATE exercises SET archived_at = now() WHERE id = $1`, s.module)
	for _, who := range []uuid.UUID{s.author, s.delegate} {
		_, err := s.give(who, s.person, rights.RoleModuleUses, nil, false)
		is(t, err, accessRoleModel.ErrNotAllowed.Err())
		grants, err := s.uc.ListAccessGrants(as(who), s.on)
		require.NoError(t, err)
		for _, g := range grants {
			require.False(t, g.CanChange || g.CanRemove || g.CanShare)
		}
	}
}

// The journal tells who gave what.
func TestGivingAccessIsJournalled(t *testing.T) {
	s := sharedModule(t, nil)
	_, err := s.give(s.delegate, s.person, rights.RoleModuleUses, nil, false)
	require.NoError(t, err)
	var shares, given int
	require.NoError(t, s.db.Pool.QueryRow(as(s.author), `SELECT count(*) FROM access_grant_log WHERE actor_id = $1 AND role_key = 'module_share' AND action = 'grant' AND subject_id = $2`, s.author, s.delegate).Scan(&shares))
	require.NoError(t, s.db.Pool.QueryRow(as(s.author), `SELECT count(*) FROM access_grant_log WHERE actor_id = $1 AND role_key = 'module_uses' AND action = 'grant' AND subject_id = $2`, s.delegate, s.person).Scan(&given))
	require.Equal(t, 1, shares)
	require.Equal(t, 1, given)
}
