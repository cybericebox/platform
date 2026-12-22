package eventStaff_test

import (
	"context"
	"errors"
	"sync"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/backend/internal/delivery/repository/postgres"
	accessGroupModel "github.com/cybericebox/backend/internal/model/accessGroup"
	eventStaffModel "github.com/cybericebox/backend/internal/model/eventStaff"
)

func constraintOf(err error) string {
	var pg *pgconn.PgError
	if errors.As(err, &pg) {
		return pg.ConstraintName
	}
	return ""
}

func (f *fixture) head() uuid.UUID {
	f.t.Helper()
	require.Equal(f.t, 1, f.scalar(`SELECT count(*) FROM event_access_grants WHERE event_id = $1 AND role_key = 'event_owner'`, f.event.ID), "exactly one head")
	var id uuid.UUID
	require.NoError(f.t, f.db.Pool.QueryRow(context.Background(), `SELECT subject_id FROM event_access_grants WHERE event_id = $1 AND role_key = 'event_owner'`, f.event.ID).Scan(&id))
	return id
}

// ownerless is the fixture's event without its owner, like one whose owner invitation nobody took up.
func ownerless(t *testing.T) (*fixture, uuid.UUID) {
	f := newFixture(t)
	admin := f.user("admin@x.test", "active", "admin")
	f.exec(`DELETE FROM event_managers WHERE event_id = $1`, f.event.ID)
	require.Zero(t, f.scalar(`SELECT count(*) FROM event_access_grants WHERE event_id = $1 AND role_key = 'event_owner'`, f.event.ID))
	return f, admin
}

// The owner of an event is never changed: not by themself and not by the platform.
func TestSetHead_TheOwnerIsNotChanged(t *testing.T) {
	f := newFixture(t)
	admin := f.user("admin@x.test", "active", "admin")
	f.user("next@x.test", "active", "user")
	_, err := f.uc.SetHead(f.as(f.owner), f.event.ID, "next@x.test")
	requireErr(t, err, accessGroupModel.ErrNotHeld)
	_, err = f.uc.SetHead(f.as(admin), f.event.ID, "next@x.test")
	requireErr(t, err, eventStaffModel.ErrAlreadyHead)
	require.Equal(t, f.owner, f.head())
}

// An invitation nobody took up is corrected: the new address replaces it, and the account that signs in is the owner.
func TestSetHead_TheAddressOfTheInvitationIsCorrected(t *testing.T) {
	f, admin := ownerless(t)
	res, err := f.uc.SetHead(f.as(admin), f.event.ID, "typo@x.test")
	require.NoError(t, err)
	require.True(t, res.Pending)
	_, err = f.uc.SetHead(f.as(admin), f.event.ID, "late@x.test")
	require.NoError(t, err)
	require.Equal(t, 1, f.scalar(`SELECT count(*) FROM event_staff_invitations WHERE closed_at IS NULL AND role_key = 'event_owner'`))
	item := f.itemFor(f.as(admin), "event_owner", "late@x.test")
	require.NotNil(t, item)
	require.False(t, item.Removable)
	require.False(t, item.ChangeUntil)
	requireErr(t, f.uc.RemoveStaff(f.as(admin), f.event.ID, item.ID), eventStaffModel.ErrOwnerProtected)

	typo := f.user("typo@x.test", "active", "user")
	require.NoError(t, f.uc.ClaimInvitations(context.Background(), typo))
	require.Empty(t, f.roles(typo))
	late := f.user("late@x.test", "active", "user")
	require.NoError(t, f.uc.ClaimInvitations(context.Background(), late))
	require.Equal(t, late, f.head())
	require.Equal(t, 1, f.closedAs("claimed"))
}

// The administrator who names themself is named as such in the journal.
func TestSetHead_TheAdministratorNamesThemself(t *testing.T) {
	f, admin := ownerless(t)
	_, err := f.uc.SetHead(f.as(admin), f.event.ID, "admin@x.test")
	require.NoError(t, err)
	require.Equal(t, admin, f.head())
	require.Equal(t, 1, f.scalar(`SELECT count(*) FROM event_journal WHERE action = 'staff.set' AND (after ->> 'self')::boolean`))
}

// Two appointments made at once leave exactly one owner.
func TestSetHead_TwoAtOnceLeaveOneOwner(t *testing.T) {
	f, admin := ownerless(t)
	f.user("a@x.test", "active", "user")
	f.user("b@x.test", "active", "user")
	contexts := []context.Context{f.as(admin), f.as(admin)}
	var wg sync.WaitGroup
	var results [2]error
	for i, address := range []string{"a@x.test", "b@x.test"} {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, results[i] = f.uc.SetHead(contexts[i], f.event.ID, address)
		}()
	}
	wg.Wait()
	refused := results[0]
	if refused == nil {
		refused = results[1]
	}
	requireErr(t, refused, eventStaffModel.ErrAlreadyHead)
	f.head()
}

// The database holds the rule: the head of an event that is not archived is not a deleted account, and the retention
// job does not list them.
func TestHead_TheAccountIsNotRemoved(t *testing.T) {
	f := newFixture(t)
	_, err := f.db.Pool.Exec(context.Background(), `UPDATE users SET deleted_at = now() WHERE id = $1`, f.owner)
	require.Equal(t, "users_head_of_event_check", constraintOf(err))
	f.exec(`UPDATE users SET inactivity_warned_at = now() - interval '1 year', last_seen = now() - interval '2 years' WHERE id = $1`, f.owner)
	due, err := f.db.Queries.ListInactiveAccountsToDelete(context.Background(), postgres.ListInactiveAccountsToDeleteParams{WarnedBefore: time.Now(), BatchSize: 10})
	require.NoError(t, err)
	require.Empty(t, due)

	f.exec(`UPDATE events SET available_from = now() - interval '2 days', archive_at = now() - interval '1 day' WHERE id = $1`, f.event.ID)
	f.exec(`UPDATE users SET deleted_at = now() WHERE id = $1`, f.owner)

	gone := f.user("gone@x.test", "active", "user")
	f.exec(`UPDATE users SET deleted_at = now() WHERE id = $1`, gone)
	_, err = f.db.Pool.Exec(context.Background(), `UPDATE event_access_grants SET subject_id = $2 WHERE event_id = $1 AND role_key = 'event_owner'`, f.event.ID, gone)
	require.Equal(t, "event_access_grants_head_alive_check", constraintOf(err))
}
