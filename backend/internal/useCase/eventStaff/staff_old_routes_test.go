package eventStaff_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	accessGroupModel "github.com/cybericebox/platform/backend/internal/model/accessGroup"
	eventManagerModel "github.com/cybericebox/platform/backend/internal/model/eventManager"
	eventStaffModel "github.com/cybericebox/platform/backend/internal/model/eventStaff"
	"github.com/cybericebox/platform/backend/internal/useCase/eventStaff"
)

// The old routes PUT and DELETE /managers/:userID answer through SetManager and RemoveManagerOf: the rules of the page, and the
// write of the old model in the same transaction.

func (f *fixture) managerRows(user uuid.UUID) int {
	return f.scalar(`SELECT count(*) FROM (SELECT event_id, subject_id AS user_id, CASE role_key WHEN 'event_owner' THEN 0 WHEN 'event_moderator' THEN 1 WHEN 'event_observer' THEN 2 END AS role FROM event_access_grants WHERE subject_type = 'user' AND role_key IN ('event_owner', 'event_moderator', 'event_observer')) held WHERE event_id = $1 AND user_id = $2`, f.event.ID, user)
}

// The old route made a deleted or a blocked account a moderator; the page invites the address and waits for a person who can hold access.
func TestOldRoute_NoModeratorFromAnAccountThatCannotHoldAccess(t *testing.T) {
	f := newFixture(t)
	ctx := f.as(f.owner)
	blocked := f.user("blocked@x.test", "blocked", "user")
	deleted := f.user("deleted@x.test", "active", "user")
	f.exec(`UPDATE users SET deleted_at = now() WHERE id = $1`, deleted)
	for _, id := range []uuid.UUID{blocked, deleted, uuid.Must(uuid.NewV7())} {
		requireErr(t, f.uc.SetManager(ctx, f.event.ID, id, false), eventStaffModel.ErrStaffNotFound)
		require.Zero(t, f.managerRows(id))
	}
	active := f.user("active@x.test", "active", "user")
	require.NoError(t, f.uc.SetManager(ctx, f.event.ID, active, false))
	require.Equal(t, 1, f.managerRows(active))
}

// The one set of rules: the owner is protected, nobody changes their own role, a moderator made an observer needs the delete key,
// and the delegation holds (a caller who does not hold every key of the role does not give it).
func TestOldRoute_TheRulesOfThePage(t *testing.T) {
	f := newFixture(t)
	ctx := f.as(f.owner)
	requireErr(t, f.uc.SetManager(ctx, f.event.ID, f.owner, false), eventStaffModel.ErrOwnerProtected)

	manager := f.user("manager@x.test", "active", "user")
	f.grantRow(f.event.ID, manager, "event_manager", nil)
	requireErr(t, f.uc.SetManager(f.as(manager), f.event.ID, manager, true), eventStaffModel.ErrOwnAccess)

	mod := f.user("mod@x.test", "active", "user")
	require.NoError(t, f.uc.SetManager(ctx, f.event.ID, mod, false))
	requireErr(t, f.withoutDeleteKey().SetManager(ctx, f.event.ID, mod, true), accessGroupModel.ErrNotHeld)
	require.Equal(t, 1, f.scalar(`SELECT count(*) FROM (SELECT event_id, subject_id AS user_id, CASE role_key WHEN 'event_owner' THEN 0 WHEN 'event_moderator' THEN 1 WHEN 'event_observer' THEN 2 END AS role FROM event_access_grants WHERE subject_type = 'user' AND role_key IN ('event_owner', 'event_moderator', 'event_observer')) held WHERE user_id = $1 AND role = 1`, mod), "the moderator was made an observer by a caller without the delete key")
	require.NoError(t, f.uc.SetManager(ctx, f.event.ID, mod, true))

	// A caller who is no staff, or who does not hold the keys of the role, gives nothing.
	stranger := f.user("stranger@x.test", "active", "user")
	other := f.user("other@x.test", "active", "user")
	requireErr(t, f.uc.SetManager(f.as(stranger), f.event.ID, other, false), accessGroupModel.ErrNotHeld)
	requireErr(t, f.without(rights.EventStaffView).SetManager(f.as(stranger), f.event.ID, other, false), accessGroupModel.ErrNotHeld)
	require.Zero(t, f.managerRows(other))

	requireErr(t, f.uc.RemoveManagerOf(ctx, f.event.ID, f.owner), eventStaffModel.ErrOwnerProtected)
	requireErr(t, f.uc.RemoveManagerOf(ctx, f.event.ID, other), eventStaffModel.ErrStaffNotFound)
	require.NoError(t, f.uc.RemoveManagerOf(ctx, f.event.ID, mod))
	require.Zero(t, f.managerRows(mod))
}

// The check and the write are one transaction: when the old model fails after it wrote, nothing of it stays.
func TestOldRoute_TheWriteOfTheOldModelIsInTheTransactionOfTheChecks(t *testing.T) {
	f := newFixture(t)
	ctx := f.as(f.owner)
	mod := f.user("mod@x.test", "active", "user")
	f.old.failAfter = errors.New("the old model fails after its write")
	require.Error(t, f.uc.SetManager(ctx, f.event.ID, mod, false))
	require.Zero(t, f.managerRows(mod), "the write of the old model stayed though the change failed")
	f.old.failAfter = nil
	// By the page, by address.
	f.user("page@x.test", "active", "user")
	f.old.failAfter = errors.New("the old model fails after its write")
	_, err := f.uc.GrantStaff(ctx, f.event.ID, eventStaff.GrantInput{Email: "page@x.test", Role: rights.RoleEventModerator})
	require.Error(t, err)
	require.Equal(t, 1, f.scalar(`SELECT count(*) FROM (SELECT event_id, subject_id AS user_id, CASE role_key WHEN 'event_owner' THEN 0 WHEN 'event_moderator' THEN 1 WHEN 'event_observer' THEN 2 END AS role FROM event_access_grants WHERE subject_type = 'user' AND role_key IN ('event_owner', 'event_moderator', 'event_observer')) held WHERE event_id = $1`, f.event.ID), "only the owner")
}

// The lock of the event staff is taken before the checks: a change that waits for it does not run its checks on stale rows, and the
// old route takes the same lock as the page.
func TestOldRoute_TakesTheLockOfTheEventStaff(t *testing.T) {
	f := newFixture(t)
	ctx := f.as(f.owner)
	mod := f.user("mod@x.test", "active", "user")
	holder, err := f.db.Pool.Begin(context.Background())
	require.NoError(t, err)
	defer func() { _ = holder.Rollback(context.Background()) }()
	_, err = holder.Exec(context.Background(), `SELECT pg_advisory_xact_lock(hashtextextended('event-staff:' || $1::uuid::text, 0))`, f.event.ID)
	require.NoError(t, err)
	done := make(chan error, 1)
	go func() { done <- f.uc.SetManager(ctx, f.event.ID, mod, false) }()
	select {
	case err = <-done:
		t.Fatalf("the old route did not wait for the lock of the event staff (%v)", err)
	case <-time.After(500 * time.Millisecond):
	}
	require.NoError(t, holder.Rollback(context.Background()))
	require.NoError(t, <-done)
}

// The claim of an invitation for a role of the old model happens in the transaction of the claim: a refusal of the old model closes
// that invitation as refused and the others are still claimed; a failure undoes the whole claim for the next sign-in.
func TestClaim_ARoleOfTheOldModelIsMadeInTheTransactionOfTheClaim(t *testing.T) {
	f := newFixture(t)
	ctx := f.as(f.owner)
	for _, in := range []eventStaff.GrantInput{{Email: "late@x.test", Role: rights.RoleEventObserver}, {Email: "late@x.test", Role: rights.RoleEventJury}} {
		_, err := f.uc.GrantStaff(ctx, f.event.ID, in)
		require.NoError(t, err)
	}
	late := f.user("late@x.test", "active", "user")
	f.old.refuse = eventManagerModel.ErrEventManagerViewerRedundant.Err()
	require.NoError(t, f.uc.ClaimInvitations(context.Background(), late))
	require.Equal(t, 1, f.closedAs("refused"))
	require.Zero(t, f.managerRows(late))
	require.True(t, f.roles(late)["event_jury"], "the other invitation of the address was not claimed")

	// A failure after the write undoes the claim of the whole address.
	f.old.refuse = nil
	_, err := f.uc.GrantStaff(ctx, f.event.ID, eventStaff.GrantInput{Email: "other@x.test", Role: rights.RoleEventModerator})
	require.NoError(t, err)
	_, err = f.uc.GrantStaff(ctx, f.event.ID, eventStaff.GrantInput{Email: "other@x.test", Role: rights.RoleEventJury})
	require.NoError(t, err)
	other := f.user("other@x.test", "active", "user")
	f.old.failAfter = errors.New("boom")
	require.Error(t, f.uc.ClaimInvitations(context.Background(), other))
	// The failing invitation stays open and left nothing; the other one of the address was claimed in a transaction of its own.
	require.Zero(t, f.managerRows(other))
	require.True(t, f.roles(other)["event_jury"])
	f.old.failAfter = nil
	require.NoError(t, f.uc.ClaimInvitations(context.Background(), other))
	require.Equal(t, 1, f.managerRows(other))
	require.True(t, f.roles(other)["event_jury"])
}
