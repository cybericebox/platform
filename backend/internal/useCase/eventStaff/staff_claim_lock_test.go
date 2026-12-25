package eventStaff_test

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/useCase/eventStaff"
)

// Every change of the staff takes the lock of the event first and the row after it (the removal and the change of an end do).
// The claim of an invitation did the opposite: it locked the row of the invitation, then asked for the lock of the event, so a claim
// and a removal in flight together made Postgres kill one of them. While the claim waits for the lock of the event it must hold
// no row.
func TestClaim_WaitsForTheLockOfTheEventBeforeItTakesTheRow(t *testing.T) {
	f := newFixture(t)
	ctx := f.as(f.owner)
	_, err := f.uc.GrantStaff(ctx, f.event.ID, eventStaff.GrantInput{Email: "late@x.test", Role: rights.RoleEventJury})
	require.NoError(t, err)
	var invID uuid.UUID
	require.NoError(t, f.db.Pool.QueryRow(context.Background(), `SELECT id FROM event_staff_invitations WHERE event_id = $1`, f.event.ID).Scan(&invID))
	late := f.user("late@x.test", "active", "user")

	// Somebody else changes the staff of the event: the lock of the event is theirs.
	holder, err := f.db.Pool.Begin(context.Background())
	require.NoError(t, err)
	defer func() { _ = holder.Rollback(context.Background()) }()
	_, err = holder.Exec(context.Background(), `SELECT pg_advisory_xact_lock(hashtextextended('event-staff:' || $1::uuid::text, 0))`, f.event.ID)
	require.NoError(t, err)

	claimed := make(chan error, 1)
	go func() { claimed <- f.uc.ClaimInvitations(context.Background(), late) }()
	time.Sleep(500 * time.Millisecond)

	// The claim waits. The row of the invitation is free: a removal that already holds the lock of the event could take it.
	probe, err := f.db.Pool.Begin(context.Background())
	require.NoError(t, err)
	defer func() { _ = probe.Rollback(context.Background()) }()
	_, err = probe.Exec(context.Background(), `SELECT id FROM event_staff_invitations WHERE id = $1 FOR UPDATE NOWAIT`, invID)
	require.NoError(t, err, "the claim holds the row of the invitation while it waits for the lock of the event")
	require.NoError(t, probe.Rollback(context.Background()))

	require.NoError(t, holder.Rollback(context.Background()))
	require.NoError(t, <-claimed)
	require.True(t, f.holds(late, rights.EventVerdictsDecide))
}

// An invitation withdrawn while the claim waited for the lock is not claimed: the row is read again under the lock.
func TestClaim_ReadsTheInvitationAgainUnderTheLock(t *testing.T) {
	f := newFixture(t)
	ctx := f.as(f.owner)
	_, err := f.uc.GrantStaff(ctx, f.event.ID, eventStaff.GrantInput{Email: "late@x.test", Role: rights.RoleEventJury})
	require.NoError(t, err)
	late := f.user("late@x.test", "active", "user")

	holder, err := f.db.Pool.Begin(context.Background())
	require.NoError(t, err)
	defer func() { _ = holder.Rollback(context.Background()) }()
	_, err = holder.Exec(context.Background(), `SELECT pg_advisory_xact_lock(hashtextextended('event-staff:' || $1::uuid::text, 0))`, f.event.ID)
	require.NoError(t, err)
	claimed := make(chan error, 1)
	go func() { claimed <- f.uc.ClaimInvitations(context.Background(), late) }()
	time.Sleep(500 * time.Millisecond)
	// The withdrawal that holds the lock closes the invitation, then lets go.
	_, err = holder.Exec(context.Background(), `UPDATE event_staff_invitations SET closed_at = now(), closed_reason = 'withdrawn' WHERE event_id = $1`, f.event.ID)
	require.NoError(t, err)
	require.NoError(t, holder.Commit(context.Background()))
	require.NoError(t, <-claimed)
	require.False(t, f.holds(late, rights.EventVerdictsDecide), "a withdrawn invitation was claimed")
}
