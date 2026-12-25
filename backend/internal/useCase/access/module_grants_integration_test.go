package access_test

import (
	"context"
	userModel "github.com/cybericebox/platform/backend/internal/model/user"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	accessRoleModel "github.com/cybericebox/platform/backend/internal/model/accessRole"
	secondFactorModel "github.com/cybericebox/platform/backend/internal/model/secondFactor"
	"github.com/cybericebox/platform/backend/internal/useCase/access"
)

func (f *fixture) module(author uuid.UUID) uuid.UUID {
	id := uuid.Must(uuid.NewV7())
	f.exec(`INSERT INTO exercises (id, name, created_by, created_at, updated_at) VALUES ($1, $2, $3, now(), now())`, id, "m"+id.String(), author)
	return id
}

func (f *fixture) usable(module, person, event uuid.UUID) (ok bool) {
	f.t.Helper()
	require.NoError(f.t, f.db.Pool.QueryRow(context.Background(), `SELECT exercise_usable_by($1, $2, $3)`, module, person, event).Scan(&ok))
	return ok
}

// The author of a module gives access to it; full access and the administrator do not.
func TestAccessToAModuleIsGivenByItsAuthorAlone(t *testing.T) {
	f := setup(t)
	root, admin := f.holder("root@test.test", rights.RoleFullAccess), f.holder("admin@test.test", rights.RoleAdministrator)
	author, person := f.user("author@test.test"), f.user("person@test.test")
	module, event := f.module(author), f.event()
	on := access.Object{ModuleID: module}
	in := access.GrantInput{SubjectType: "user", SubjectID: person, Role: rights.RoleModuleUses}

	require.True(t, f.usable(module, author, event), "the author owns the module from the start")
	require.False(t, f.usable(module, person, event))
	for _, other := range []uuid.UUID{root, admin, person} {
		_, err := f.uc.GrantAccessRole(as(other), on, in)
		is(t, err, accessRoleModel.ErrNotAllowed.Err())
	}
	id, err := f.uc.GrantAccessRole(as(author), on, in)
	require.NoError(t, err)
	require.True(t, f.usable(module, person, event))

	is(t, f.uc.RevokeAccessGrant(as(root), on, id), accessRoleModel.ErrNotAllowed.Err())
	changed, err := f.uc.UpdateModuleGrant(as(author), module, id, access.GrantPatch{Role: rights.RoleModuleReads})
	require.NoError(t, err)
	require.True(t, f.usable(module, person, event), "who was given access may add the module")
	require.NoError(t, f.uc.RevokeAccessGrant(as(author), on, changed))

	// The author's own place is not taken back.
	grants, err := f.uc.ListAccessGrants(as(author), on)
	require.NoError(t, err)
	require.Len(t, grants, 1)
	is(t, f.uc.RevokeAccessGrant(as(author), on, grants[0].ID), accessRoleModel.ErrRoleNotForObject.Err())

	// Neither is it changed, and the author gives three roles only.
	_, err = f.uc.UpdateModuleGrant(as(author), module, grants[0].ID, access.GrantPatch{Role: rights.RoleModuleUses})
	is(t, err, accessRoleModel.ErrRoleNotForObject.Err())
	for _, role := range []string{rights.RoleModuleAuthor, rights.RoleModuleExport} {
		_, err = f.uc.GrantAccessRole(as(author), on, access.GrantInput{SubjectType: "user", SubjectID: person, Role: role})
		is(t, err, accessRoleModel.ErrRoleNotForObject.Err())
	}
	offered, err := f.uc.ListModuleRoles(as(author), module)
	require.NoError(t, err)
	require.Len(t, offered, 3)
}

// An author whose account is deleted or blocked leaves the module and what was given on it; full access names the next
// author.
func TestModuleStaysWhenTheAccountOfItsAuthorIsDeleted(t *testing.T) {
	f := setup(t)
	root := f.holder("root@test.test", rights.RoleFullAccess)
	author, person := f.user("author@test.test"), f.user("person@test.test")
	f.user("next@test.test")
	module, event := f.module(author), f.event()
	_, err := f.uc.GrantAccessRole(as(author), access.Object{ModuleID: module}, access.GrantInput{SubjectType: "user", SubjectID: person, Role: rights.RoleModuleUses})
	require.NoError(t, err)

	// What deleting an account does to its access.
	f.exec(`UPDATE users SET deleted_at = now() WHERE id = $1`, author)
	require.NoError(t, f.db.Queries.RemoveAccountAccess(context.Background(), postgres.RemoveAccountAccessParams{ActorID: author, UserID: author}))

	require.True(t, f.usable(module, person, event), "what was given stays")
	grants, err := f.uc.ListAccessGrants(as(root), access.Object{ModuleID: module})
	require.NoError(t, err)
	require.Len(t, grants, 1)
	require.NoError(t, f.uc.SetModuleAuthor(as(root), module, "next@test.test", uuid.Nil))
}

// A module is handed over by its author; full access names an author only for a module left without one.
func TestModuleLeftWithoutAnAuthorGetsOne(t *testing.T) {
	f := setup(t)
	root := f.holder("root@test.test", rights.RoleFullAccess)
	author, next := f.user("author@test.test"), f.user("next@test.test")
	module, event := f.module(author), f.event()

	is(t, f.uc.SetModuleAuthor(as(root), module, "next@test.test", uuid.Nil), accessRoleModel.ErrNotAllowed.Err())
	f.exec(`UPDATE users SET status = 'blocked' WHERE id = $1`, author)
	require.NoError(t, f.uc.SetModuleAuthor(as(root), module, "next@test.test", uuid.Nil))
	require.True(t, f.usable(module, next, event))
	require.NoError(t, f.uc.SetModuleAuthor(as(next), module, "root@test.test", uuid.Nil))
	require.False(t, f.usable(module, next, event), "the module was handed over")

	// The new author may be named by the account chosen from the search, under the same rules.
	is(t, f.uc.SetModuleAuthor(as(root), module, "", uuid.Must(uuid.NewV7())), userModel.ErrUserNotFound.Err())
	is(t, f.uc.SetModuleAuthor(as(next), module, "", next), accessRoleModel.ErrNotAllowed.Err())
	require.NoError(t, f.uc.SetModuleAuthor(as(root), module, "", next))
	require.True(t, f.usable(module, next, event))
}

// Giving or taking a module for viewing or using is routine; anything more asks a fresh confirmation.
func TestModuleGrantsAreConfirmedFromEditingUp(t *testing.T) {
	f := setup(t)
	author := f.user("confirm-author@test.test")
	module := f.module(author)
	on := access.Object{ModuleID: module}
	unconfirmed := secondFactorModel.WithConfirmation(as(author), func(context.Context) error { return secondFactorModel.ErrStepUpRequired.Err() })
	give := func(ctx context.Context, email, role string) (uuid.UUID, error) {
		return f.uc.GrantAccessRole(ctx, on, access.GrantInput{SubjectType: "user", SubjectID: f.user(email), Role: role})
	}

	uses, err := give(unconfirmed, "uses@test.test", rights.RoleModuleUses)
	require.NoError(t, err)
	reads, err := give(unconfirmed, "reads@test.test", rights.RoleModuleReads)
	require.NoError(t, err)
	_, err = give(unconfirmed, "edits@test.test", rights.RoleModuleEditor)
	is(t, err, secondFactorModel.ErrStepUpRequired.Err())
	edits, err := give(as(author), "edits2@test.test", rights.RoleModuleEditor)
	require.NoError(t, err)

	// Raising a grant and lowering one touch editing; a change between viewing and using does not.
	_, err = f.uc.UpdateModuleGrant(unconfirmed, module, reads, access.GrantPatch{Role: rights.RoleModuleEditor})
	is(t, err, secondFactorModel.ErrStepUpRequired.Err())
	_, err = f.uc.UpdateModuleGrant(unconfirmed, module, edits, access.GrantPatch{Role: rights.RoleModuleReads})
	is(t, err, secondFactorModel.ErrStepUpRequired.Err())
	_, err = f.uc.UpdateModuleGrant(unconfirmed, module, uses, access.GrantPatch{Role: rights.RoleModuleReads})
	require.NoError(t, err)

	is(t, f.uc.RevokeAccessGrant(unconfirmed, on, edits), secondFactorModel.ErrStepUpRequired.Err())
	require.NoError(t, f.uc.RevokeAccessGrant(unconfirmed, on, reads))
}
