package access_test

import (
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/backend/internal/authz/rights"
	accessRoleModel "github.com/cybericebox/backend/internal/model/accessRole"
	"github.com/cybericebox/backend/internal/useCase/access"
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

	full, err := f.uc.AccessJournal(as(root), access.JournalFilter{PersonID: person})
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
	bare, err := f.uc.AccessJournal(as(observer), access.JournalFilter{EventID: event})
	require.NoError(t, err)
	require.Len(t, bare.Entries, 1)
	require.Empty(t, bare.Entries[0].SubjectName+bare.Entries[0].ActorName+bare.Entries[0].Reason)
	require.Equal(t, &person, bare.Entries[0].SubjectID)

	older, err := f.uc.AccessJournal(as(root), access.JournalFilter{PersonID: person, Before: entry.ID})
	require.NoError(t, err)
	require.Empty(t, older.Entries)
	other, err := f.uc.AccessJournal(as(root), access.JournalFilter{ModuleID: uuid.Must(uuid.NewV7())})
	require.NoError(t, err)
	require.Empty(t, other.Entries)
	_, err = f.uc.AccessJournal(as(support), access.JournalFilter{})
	is(t, err, accessRoleModel.ErrNotAllowed.Err())
}
