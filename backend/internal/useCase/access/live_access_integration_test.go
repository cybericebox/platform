package access_test

import (
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/useCase/access"
)

// Who holds which role is read with roles.view. The right to give roles sleeps without a second factor: it then shows
// no addresses, and does not refuse the list.
func TestTheHoldersAreReadWithoutASecondFactor(t *testing.T) {
	f := setup(t)
	event := f.event()
	admin := f.holder("admin@test.test", "admin")
	f.holder("other@test.test", rights.RoleSupport)

	with, err := f.uc.ListAccessGrants(as(admin), access.Object{})
	require.NoError(t, err)
	require.NotEmpty(t, with)

	f.noFactor[admin] = true
	for _, on := range []access.Object{{}, {EventID: event}} {
		grants, listErr := f.uc.ListAccessGrants(as(admin), on)
		require.NoError(t, listErr)
		if on.EventID == uuid.Nil {
			require.Len(t, grants, len(with))
		}
	}
}

// An invitation names its address for who reads personal data, and a change at an event that is gone says so.
func TestTheJournalNamesInvitationsAndDeletedObjects(t *testing.T) {
	f := setup(t)
	event, gone, invitation := f.event(), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	root := f.holder("root@test.test", rights.RoleFullAccess)
	f.exec(`INSERT INTO event_staff_invitations (id, event_id, email, role_key, invited_by, valid_until)
VALUES ($1, $2, 'late@test.test', 'event_jury', $3, now() + interval '1 day')`, invitation, event, root)
	f.exec(`INSERT INTO access_grant_log (actor_id, action, scope_type, event_id, subject_type, subject_id, role_key)
VALUES ($1, 'invite', 'event', $2, 'invitation', $3, 'event_jury'), ($1, 'grant', 'event', $4, 'user', $1, 'event_jury')`, root, event, invitation, gone)

	page, err := f.uc.AccessJournal(as(root), access.JournalFilter{})
	require.NoError(t, err)
	require.Len(t, page.Entries, 2)
	require.True(t, page.Entries[0].ObjectDeleted)
	require.False(t, page.Entries[1].ObjectDeleted)
	require.Equal(t, "late@test.test", page.Entries[1].SubjectEmail)
	require.Equal(t, "late@test.test", page.Entries[1].SubjectName)

	viewer := f.user("auditor@test.test")
	f.exec(`INSERT INTO access_roles (key, name, kind) VALUES ('custom_log', 'Log', 'platform')`)
	f.exec(`INSERT INTO access_role_rights (role_key, right_key) VALUES ('custom_log', 'audit.view')`)
	f.exec(`INSERT INTO access_grants (subject_id, role_key) VALUES ($1, 'custom_log')`, viewer)
	page, err = f.uc.AccessJournal(as(viewer), access.JournalFilter{})
	require.NoError(t, err)
	require.Len(t, page.Entries, 2)
	require.Empty(t, page.Entries[1].SubjectEmail)
	require.Empty(t, page.Entries[1].SubjectName)
	require.True(t, page.Entries[0].ObjectDeleted)
}
