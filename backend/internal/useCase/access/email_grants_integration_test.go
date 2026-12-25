package access_test

import (
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	accessRoleModel "github.com/cybericebox/platform/backend/internal/model/accessRole"
	"github.com/cybericebox/platform/backend/internal/useCase/access"
)

// A module is given by the exact address of an account in use; no other address is given anything, and the refusal names
// the field.
func TestAModuleRoleIsGivenByTheExactAddress(t *testing.T) {
	f := setup(t)
	module := uuid.Must(uuid.NewV7())
	f.exec(`INSERT INTO exercises (id, name, created_at, updated_at) VALUES ($1, 'm', now(), now())`, module)
	keeper, person := f.user("keeper@test.test"), f.user("reader@test.test")
	f.exec(`INSERT INTO module_access_grants (exercise_id, subject_id, role_key) VALUES ($1, $2, 'module_owner')`, module, keeper)
	on := access.Object{ModuleID: module}
	give := func(address string) error {
		_, err := f.uc.GrantAccessRole(as(keeper), on, access.GrantInput{SubjectType: "user", Email: address, Role: rights.RoleModuleReads})
		return err
	}
	is(t, give("nobody@test.test"), accessRoleModel.ErrNoAccountForEmail.Err())
	is(t, give("reader@test"), accessRoleModel.ErrNoAccountForEmail.Err())
	require.NoError(t, give(" Reader@Test.Test "))
	mine, err := f.uc.MyRights(as(person))
	require.NoError(t, err)
	require.Contains(t, mine.Modules[module].Active, rights.ModuleOpenFull)

	roles, err := f.uc.ListModuleRoles(as(keeper), module)
	require.NoError(t, err)
	require.NotEmpty(t, roles)
	for _, r := range roles {
		require.Equal(t, rights.KindModule, r.Kind)
		require.NotEqual(t, rights.RoleModuleOwner, r.Key)
	}
	_, err = f.uc.ListModuleRoles(as(person), module)
	is(t, err, accessRoleModel.ErrNotAllowed.Err())
}

// Who does not handle groups cannot give a role to one, and learns nothing: the answer is that of a group that is not
// there.
func TestAGroupIsGivenOnlyByWhoHandlesGroups(t *testing.T) {
	f := setup(t)
	event := f.event()
	owner := f.user("owner@test.test")
	f.exec(`INSERT INTO event_access_grants (event_id, subject_id, role_key) VALUES ($1, $2, 'event_owner')`, event, owner)
	group := uuid.Must(uuid.NewV7())
	f.exec(`INSERT INTO access_groups (id, name) VALUES ($1, 'customer')`, group)
	for _, id := range []uuid.UUID{group, uuid.Must(uuid.NewV7())} {
		_, err := f.uc.GrantAccessRole(as(owner), access.Object{EventID: event}, access.GrantInput{SubjectType: "group", SubjectID: id, Role: rights.RoleEventObserver})
		is(t, err, accessRoleModel.ErrSubjectNotFound.Err())
	}
}
