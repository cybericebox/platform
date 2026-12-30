package access_test

import (
	"context"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/rightsRepo"
	accessRoleModel "github.com/cybericebox/platform/backend/internal/model/accessRole"
	"github.com/cybericebox/platform/backend/internal/useCase/access"
)

func TestTheRolesOfAPersonAndTheJournal(t *testing.T) {
	f := setup(t)
	root := f.holder("root@test.test", rights.RoleFullAccess)
	observer := f.holder("observer@test.test", rights.RoleObserver)
	support := f.holder("support@test.test", rights.RoleSupport)
	person := f.user("person@test.test")
	event := f.event()
	on := access.Object{EventID: event}
	_, err := f.uc.GrantAccessRole(as(root), on, access.GrantInput{SubjectType: "user", SubjectID: person, Role: rights.RoleEventJury, Reason: "shift"})
	require.NoError(t, err)

	list, err := f.uc.PersonAccessGrants(as(observer), person)
	require.NoError(t, err)
	require.Len(t, list, 1)
	require.Equal(t, rights.RoleEventJury, list[0].Role)
	require.Equal(t, "Event", list[0].ObjectName)
	require.Equal(t, &event, list[0].EventID)
	require.Nil(t, list[0].GroupID)
	_, err = f.uc.PersonAccessGrants(as(support), person)
	is(t, err, accessRoleModel.ErrNotAllowed.Err())

	mine, err := f.uc.MyRights(as(person))
	require.NoError(t, err)
	require.Equal(t, "Event", mine.Events[event].Name)

	full, err := f.uc.AccessJournal(as(root), access.JournalFilter{PersonIDs: []uuid.UUID{person}})
	require.NoError(t, err)
	require.Len(t, full.Entries, 1)
	require.False(t, full.More)
	entry := full.Entries[0]
	require.Equal(t, "grant", entry.Action)
	require.Equal(t, "person@test.test", entry.SubjectName)
	require.Equal(t, "root@test.test", entry.ActorName)
	require.Equal(t, "shift", entry.Reason)
	require.Equal(t, "Event", entry.ObjectName)

	// The observer reads the journal without personal data.
	bare, err := f.uc.AccessJournal(as(observer), access.JournalFilter{EventIDs: []uuid.UUID{event}})
	require.NoError(t, err)
	require.Len(t, bare.Entries, 1)
	require.Empty(t, bare.Entries[0].SubjectName+bare.Entries[0].ActorName+bare.Entries[0].Reason)
	require.Equal(t, &person, bare.Entries[0].SubjectID)

	older, err := f.uc.AccessJournal(as(root), access.JournalFilter{PersonIDs: []uuid.UUID{person}, Before: entry.ID})
	require.NoError(t, err)
	require.Empty(t, older.Entries)
	one, err := f.uc.AccessJournal(as(root), access.JournalFilter{PageSize: 1})
	require.NoError(t, err)
	require.Len(t, one.Entries, 1)
	next, err := f.uc.AccessJournal(as(root), access.JournalFilter{PageSize: 1, Before: one.Entries[0].ID})
	require.NoError(t, err)
	require.Equal(t, one.More, len(next.Entries) == 1)
	other, err := f.uc.AccessJournal(as(root), access.JournalFilter{ModuleIDs: []uuid.UUID{uuid.Must(uuid.NewV7())}})
	require.NoError(t, err)
	require.Empty(t, other.Entries)
	// Several values of one filter give their union; events and modules are one filter.
	union, err := f.uc.AccessJournal(as(root), access.JournalFilter{EventIDs: []uuid.UUID{event}, ModuleIDs: []uuid.UUID{uuid.Must(uuid.NewV7())}, PersonIDs: []uuid.UUID{person, uuid.Must(uuid.NewV7())}})
	require.NoError(t, err)
	require.Len(t, union.Entries, 1)
	_, err = f.uc.AccessJournal(as(support), access.JournalFilter{})
	is(t, err, accessRoleModel.ErrNotAllowed.Err())
}

// The list of who holds which role gives addresses and reasons to who gives roles or may read personal data.
func TestTheListOfGrantsKeepsAddressesFromWhoOnlyLooks(t *testing.T) {
	f := setup(t)
	root := f.holder("root@test.test", rights.RoleFullAccess)
	person := f.user("person@test.test")
	event := f.event()
	on := access.Object{EventID: event}
	_, err := f.uc.GrantAccessRole(as(root), on, access.GrantInput{SubjectType: "user", SubjectID: person, Role: rights.RoleEventModerator + "x"})
	require.Error(t, err)
	_, err = f.uc.GrantAccessRole(as(root), on, access.GrantInput{SubjectType: "user", SubjectID: person, Role: rights.RoleEventJury, Reason: "shift"})
	require.NoError(t, err)
	viewer := f.user("viewer@test.test")
	f.exec(`INSERT INTO event_access_grants (event_id, subject_id, role_key) VALUES ($1, $2, 'event_moderator')`, event, viewer)

	list, err := f.uc.ListAccessGrants(as(viewer), on)
	require.NoError(t, err)
	require.Len(t, list, 2)
	for _, g := range list {
		require.Empty(t, g.SubjectEmail+g.Reason)
		require.NotContains(t, g.SubjectName, "@")
	}
	full, err := f.uc.ListAccessGrants(as(root), on)
	require.NoError(t, err)
	require.Contains(t, []string{full[0].SubjectEmail, full[1].SubjectEmail}, "person@test.test")
}

// Who holds no right to give roles gives and takes nothing, even when they hold every right of the role themself.
func TestWithoutTheRightToGiveNothingIsGivenOrTaken(t *testing.T) {
	f := setup(t)
	root := f.holder("root@test.test", rights.RoleFullAccess)
	support := f.holder("support@test.test", rights.RoleSupport)
	other := f.holder("other@test.test", rights.RoleSupport)
	person := f.user("person@test.test")

	_, err := f.uc.GrantAccessRole(as(support), access.Object{}, access.GrantInput{SubjectType: "user", SubjectID: person, Role: rights.RoleSupport})
	is(t, err, accessRoleModel.ErrNotAllowed.Err())
	var grant uuid.UUID
	require.NoError(t, f.db.Pool.QueryRow(context.Background(), `SELECT id FROM access_grants WHERE subject_id = $1`, other).Scan(&grant))
	is(t, f.uc.RevokeAccessGrant(as(support), access.Object{}, grant), accessRoleModel.ErrNotAllowed.Err())

	accounts := rights.NewAccounts(rights.NewChecker(rightsRepo.New(f.db.Queries), rights.FactorsOff, nil), rightsRepo.New(f.db.Queries))
	gives, err := accounts.MayGiveRole(context.Background(), support, rights.RoleSupport)
	require.NoError(t, err)
	require.False(t, gives, "covering a role is not the right to give it")
	gives, err = accounts.MayGiveRole(context.Background(), root, rights.RoleSupport)
	require.NoError(t, err)
	require.True(t, gives)
	// Acting on an account asks to hold everything the person holds.
	manages, err := accounts.MayManage(context.Background(), support, other)
	require.NoError(t, err)
	require.True(t, manages)
	manages, err = accounts.MayManage(context.Background(), support, root)
	require.NoError(t, err)
	require.False(t, manages)
}

// A role is not widened or removed unnoticed: the journal names the rights a change gained and lost, the lists count who
// holds a role, and the refusal to delete a held role says how many.
func TestChangesOfARoleAreJournaledAndItsHoldersCounted(t *testing.T) {
	f := setup(t)
	root := f.holder("root@test.test", rights.RoleFullAccess)
	role, err := f.uc.CreateAccessRole(as(root), uuid.Nil, access.RoleInput{Name: "Desk", Kind: rights.KindPlatform, Rights: []rights.Right{rights.UsersView}})
	require.NoError(t, err)
	person := f.user("person@test.test")
	grant, err := f.uc.GrantAccessRole(as(root), access.Object{}, access.GrantInput{SubjectType: "user", SubjectID: person, Role: role.Key})
	require.NoError(t, err)

	changed, err := f.uc.UpdateAccessRole(as(root), uuid.Nil, role.Key, access.RoleInput{Name: "Desk 2", Rights: []rights.Right{rights.UsersView, rights.UsersStatus}})
	require.NoError(t, err)
	require.Equal(t, int64(1), changed.HoldersPeople)
	list, err := f.uc.ListAccessRoles(as(root), uuid.Nil)
	require.NoError(t, err)
	for _, r := range list {
		if r.Key == role.Key {
			require.Equal(t, int64(1), r.HoldersPeople)
			require.Zero(t, r.HoldersGroups)
		}
	}
	err = f.uc.DeleteAccessRole(as(root), uuid.Nil, role.Key)
	is(t, err, accessRoleModel.ErrRoleInUse.Err())

	require.NoError(t, f.uc.RevokeAccessGrant(as(root), access.Object{}, grant))
	require.NoError(t, f.uc.DeleteAccessRole(as(root), uuid.Nil, role.Key))
	journal, err := f.uc.AccessJournal(as(root), access.JournalFilter{Roles: []string{role.Key, "no_such_role"}})
	require.NoError(t, err)
	byAction := map[string]access.JournalEntry{}
	for _, e := range journal.Entries {
		byAction[e.Action] = e
	}
	require.Equal(t, []string{"users.view"}, byAction["role.create"].AddedRights)
	require.Equal(t, []string{"users.status"}, byAction["role.update"].AddedRights)
	require.Empty(t, byAction["role.update"].RemovedRights)
	require.Equal(t, []string{"users.view", "users.status"}, byAction["role.delete"].RemovedRights)
	require.Equal(t, "Desk 2", byAction["role.delete"].RoleName, "the name stays after the role is gone")
}
