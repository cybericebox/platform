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

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	accessGroupModel "github.com/cybericebox/platform/backend/internal/model/accessGroup"
	eventStaffModel "github.com/cybericebox/platform/backend/internal/model/eventStaff"
	"github.com/cybericebox/platform/backend/internal/useCase/eventStaff"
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

func (f *fixture) notices(kind string, user uuid.UUID) int {
	return f.scalar(`SELECT count(*) FROM signal_outbox WHERE signal_type = $1 AND payload ->> 'subject_user_id' = $2`, kind, user.String())
}

// The owner passes the event on: they leave the team, what they gave others stays, and both are told.
func TestSetHead_TheOwnerPassesTheEventOn(t *testing.T) {
	f := newFixture(t)
	next := f.user("next@x.test", "active", "user")
	other := f.user("other@x.test", "active", "user")
	f.makeManager(1, other)
	f.grantRow(f.event.ID, f.owner, "event_jury", nil)
	res, err := f.uc.SetHead(f.as(f.owner), f.event.ID, eventStaff.HeadInput{Email: "next@x.test"})
	require.NoError(t, err)
	require.False(t, res.Pending)
	require.Equal(t, next, f.head())
	require.Empty(t, f.roles(f.owner), "the former owner leaves the team")
	require.Zero(t, f.managerRows(f.owner))
	require.True(t, f.roles(other)["event_moderator"], "nobody else changes")
	require.Equal(t, 1, f.notices("event.head.assigned", next))
	require.Equal(t, 1, f.notices("event.head.removed", f.owner))
	require.Contains(t, f.journalActions(), "staff.head_changed")
}

// What the former owner offered stays: a waiting invitation of theirs becomes the new owner's and is taken up.
func TestSetHead_WaitingInvitationsMoveToTheNewOwner(t *testing.T) {
	f := newFixture(t)
	next := f.user("next@x.test", "active", "user")
	until := time.Now().Add(72 * time.Hour).Truncate(time.Second)
	_, err := f.uc.GrantStaff(f.as(f.owner), f.event.ID, eventStaff.GrantInput{Email: "judge@x.test", Role: rights.RoleEventJury, Until: &until})
	require.NoError(t, err)
	_, err = f.uc.GrantStaff(f.as(f.owner), f.event.ID, eventStaff.GrantInput{Email: "mod@x.test", Role: rights.RoleEventModerator})
	require.NoError(t, err)

	_, err = f.uc.SetHead(f.as(f.owner), f.event.ID, eventStaff.HeadInput{Email: "next@x.test"})
	require.NoError(t, err)
	require.Equal(t, 2, f.scalar(`SELECT count(*) FROM event_staff_invitations WHERE closed_at IS NULL AND invited_by = $1`, next))
	require.Equal(t, 1, f.scalar(`SELECT count(*) FROM event_journal WHERE action = 'staff.head_changed' AND (after ->> 'invitations_moved')::int = 2`))

	judge := f.user("judge@x.test", "active", "user")
	require.NoError(t, f.uc.ClaimInvitations(context.Background(), judge))
	require.True(t, f.roles(judge)["event_jury"])
	require.Equal(t, 1, f.scalar(`SELECT count(*) FROM event_access_grants WHERE subject_id = $1 AND expires_at = $2`, judge, until))
	mod := f.user("mod@x.test", "active", "user")
	require.NoError(t, f.uc.ClaimInvitations(context.Background(), mod))
	require.Equal(t, 1, f.managerRows(mod))
}

// Somebody else than the head gives a reason; a moderator cannot move the head at all.
func TestSetHead_WhoMayAndTheReason(t *testing.T) {
	f := newFixture(t)
	next := f.user("next@x.test", "active", "user")
	admin := f.user("admin@x.test", "active", "admin")
	mod := f.user("mod@x.test", "active", "user")
	f.makeManager(1, mod)
	_, err := f.uc.SetHead(f.as(mod), f.event.ID, eventStaff.HeadInput{Email: "next@x.test", Reason: "r"})
	requireErr(t, err, accessGroupModel.ErrNotHeld)
	_, err = f.uc.SetHead(f.as(admin), f.event.ID, eventStaff.HeadInput{Email: "next@x.test"})
	requireErr(t, err, eventStaffModel.ErrHeadReasonRequired)
	_, err = f.uc.SetHead(f.as(admin), f.event.ID, eventStaff.HeadInput{Email: "owner@x.test", Reason: "r"})
	requireErr(t, err, eventStaffModel.ErrAlreadyHead)
	_, err = f.uc.SetHead(f.as(admin), f.event.ID, eventStaff.HeadInput{Email: "next@x.test", Reason: "the head left"})
	require.NoError(t, err)
	require.Equal(t, next, f.head())
	// The administrator appoints the owner only: the owner builds the team.
	requireErr(t, f.give(f.as(admin), "mod@x.test", rights.RoleEventManager, nil), accessGroupModel.ErrNotHeld)
	require.Equal(t, 1, f.scalar(`SELECT count(*) FROM event_journal WHERE action = 'staff.head_changed' AND reason = 'the head left'`))

	// The administrator appointing themselves is named as such.
	_, err = f.uc.SetHead(f.as(admin), f.event.ID, eventStaff.HeadInput{Email: "admin@x.test", Reason: "nobody else"})
	require.NoError(t, err)
	require.Equal(t, admin, f.head())
	require.Equal(t, 1, f.scalar(`SELECT count(*) FROM event_journal WHERE action = 'staff.head_changed' AND (after ->> 'self_appointed')::boolean`))
	require.Equal(t, 1, f.scalar(`SELECT count(*) FROM signal_outbox WHERE signal_type = 'event.head.removed' AND payload ->> 'note' = 'Адміністратор платформи призначив себе власником.'`))
}

// An address without an account is invited; the head stays until it signs in, then the event moves.
func TestSetHead_AnInvitedHead(t *testing.T) {
	f := newFixture(t)
	res, err := f.uc.SetHead(f.as(f.owner), f.event.ID, eventStaff.HeadInput{Email: "first@x.test"})
	require.NoError(t, err)
	require.True(t, res.Pending)
	// A second invitation replaces the first: one head to become.
	_, err = f.uc.SetHead(f.as(f.owner), f.event.ID, eventStaff.HeadInput{Email: "late@x.test"})
	require.NoError(t, err)
	require.Equal(t, 1, f.scalar(`SELECT count(*) FROM event_staff_invitations WHERE closed_at IS NULL AND role_key = 'event_owner'`))
	require.Equal(t, f.owner, f.head())

	late := f.user("late@x.test", "active", "user")
	require.NoError(t, f.uc.ClaimInvitations(context.Background(), late))
	require.Equal(t, late, f.head())
	require.Empty(t, f.roles(f.owner))
	require.Equal(t, 1, f.closedAs("claimed"))
}

// An invitation of a head is withdrawn by those who appoint one; the head itself is never removed from the list.
func TestSetHead_TheInvitationIsWithdrawn(t *testing.T) {
	f := newFixture(t)
	_, err := f.uc.SetHead(f.as(f.owner), f.event.ID, eventStaff.HeadInput{Email: "late@x.test"})
	require.NoError(t, err)
	item := f.itemFor(f.as(f.owner), "event_owner", "late@x.test")
	require.NotNil(t, item)
	require.True(t, item.Removable)
	require.False(t, item.ChangeUntil)
	require.NoError(t, f.uc.RemoveStaff(f.as(f.owner), f.event.ID, item.ID))
	late := f.user("late@x.test", "active", "user")
	require.NoError(t, f.uc.ClaimInvitations(context.Background(), late))
	require.Equal(t, f.owner, f.head())
}

// Two changes made at once leave exactly one head.
func TestSetHead_TwoAtOnceLeaveOneHead(t *testing.T) {
	f := newFixture(t)
	admin := f.user("admin@x.test", "active", "admin")
	f.user("a@x.test", "active", "user")
	f.user("b@x.test", "active", "user")
	contexts := []context.Context{f.as(admin), f.as(admin)}
	var wg sync.WaitGroup
	var results [2]error
	for i, address := range []string{"a@x.test", "b@x.test"} {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, err := f.uc.SetHead(contexts[i], f.event.ID, eventStaff.HeadInput{Email: address, Reason: "r"})
			results[i] = err
		}()
	}
	wg.Wait()
	require.NoError(t, errors.Join(results[:]...))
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
