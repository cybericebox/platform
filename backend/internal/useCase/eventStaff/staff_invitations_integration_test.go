package eventStaff_test

import (
	"context"
	"fmt"
	"os"
	"sync"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	accessGroupModel "github.com/cybericebox/platform/backend/internal/model/accessGroup"
	eventStaffModel "github.com/cybericebox/platform/backend/internal/model/eventStaff"
	"github.com/cybericebox/platform/backend/internal/useCase/eventStaff"
)

func (f *fixture) invitations() int {
	return f.scalar(`SELECT count(*) FROM event_staff_invitations WHERE event_id = $1 AND closed_at IS NULL`, f.event.ID)
}

func (f *fixture) closedAs(reason string) int {
	return f.scalar(`SELECT count(*) FROM event_staff_invitations WHERE event_id = $1 AND closed_reason = $2`, f.event.ID, reason)
}

// The answer is the same for an address with an account and for an address with none; the second is stored as an invitation
// that waits 14 days and sends a letter that names the event, the role and the way in.
func TestInvite_TheAnswerDoesNotTellWhetherTheAddressHasAnAccount(t *testing.T) {
	f := newFixture(t)
	ctx := f.as(f.owner)
	f.user("here@x.test", "active", "user")
	until := future(72 * time.Hour)

	known, err := f.uc.GrantStaff(ctx, f.event.ID, eventStaff.GrantInput{Email: "Here@X.test", Role: rights.RoleEventJury, Until: until})
	require.NoError(t, err)
	unknown, err := f.uc.GrantStaff(ctx, f.event.ID, eventStaff.GrantInput{Email: "Nobody@X.test", Role: rights.RoleEventJury, Until: until})
	require.NoError(t, err)
	require.Equal(t, "here@x.test", known.Email)
	require.Equal(t, "nobody@x.test", unknown.Email)
	known.Email, unknown.Email = "", ""
	require.Equal(t, known, unknown, "the answers differ only by what the caller typed")

	require.Equal(t, 1, f.invitations())
	require.Equal(t, 1, f.scalar(`SELECT count(*) FROM event_access_grants WHERE role_key = 'event_jury'`))
	require.Len(t, f.mail.sent, 1, "the person with an account is told by a notice, the address with none by a letter")
	msg := f.mail.sent[0]
	require.Equal(t, "nobody@x.test", msg.To)
	require.Contains(t, msg.Subject+msg.Text, "Event cup")
	require.Contains(t, msg.Text, "https://cup.events.test/")
	require.Contains(t, msg.Text, "14")
	require.Contains(t, msg.HTML, "https://cup.events.test/")

	l, err := f.uc.ListStaff(ctx, f.event.ID)
	require.NoError(t, err)
	inv := f.itemFor(ctx, rights.RoleEventJury, "nobody@x.test")
	require.NotNil(t, inv)
	require.Equal(t, eventStaff.KindInvitation, inv.Kind)
	require.True(t, inv.Pending)
	require.True(t, inv.Mailed)
	require.Equal(t, eventStaff.EffectNow, inv.Effect)
	require.WithinDuration(t, time.Now().Add(eventStaff.InvitationValidity), *inv.ValidUntil, time.Minute)
	require.NotNil(t, inv.Until)
	_ = l

	// The address is in no journal of the event.
	var withAddress int
	require.NoError(t, f.db.Pool.QueryRow(context.Background(), `SELECT count(*) FROM event_journal WHERE event_id = $1 AND (before::text LIKE '%@%' OR after::text LIKE '%@%' OR object_label LIKE '%@%')`, f.event.ID).Scan(&withAddress))
	require.Zero(t, withAddress)
	require.Equal(t, 1, f.scalar(`SELECT count(*) FROM access_grant_log WHERE event_id = $1 AND action = 'invite' AND subject_type = 'invitation'`, f.event.ID))
}

// A person who has an account that cannot hold access yet (not confirmed, blocked) is invited the same way, and a failed
// letter does not change the answer; the row says it was not mailed.
func TestInvite_AccountsThatCannotHoldAccessAndAFailedLetter(t *testing.T) {
	f := newFixture(t)
	ctx := f.as(f.owner)
	f.user("new@x.test", "incomplete", "user")
	f.user("blocked@x.test", "blocked", "user")
	f.mail.fail = true
	for _, a := range []string{"new@x.test", "blocked@x.test"} {
		_, err := f.uc.GrantStaff(ctx, f.event.ID, eventStaff.GrantInput{Email: a, Role: rights.RoleEventJury})
		require.NoError(t, err)
	}
	require.Equal(t, 2, f.invitations())
	require.Equal(t, 0, f.scalar(`SELECT count(*) FROM event_access_grants WHERE role_key = 'event_jury'`))
	inv := f.itemFor(ctx, rights.RoleEventJury, "new@x.test")
	require.False(t, inv.Mailed)
	// Inviting again renews the open invitation and sends the letter.
	f.mail.fail = false
	_, err := f.uc.GrantStaff(ctx, f.event.ID, eventStaff.GrantInput{Email: "new@x.test", Role: rights.RoleEventJury})
	require.NoError(t, err)
	require.Equal(t, 2, f.invitations())
	require.True(t, f.itemFor(ctx, rights.RoleEventJury, "new@x.test").Mailed)
	require.Len(t, f.mail.sent, 1)
}

// An invitation becomes the grant when that address signs in with a confirmed account; the grant is the inviter's.
func TestClaim_AnInvitationBecomesTheGrantWhenTheAddressSignsIn(t *testing.T) {
	f := newFixture(t)
	ctx := f.as(f.owner)
	until := future(96 * time.Hour)
	_, err := f.uc.GrantStaff(ctx, f.event.ID, eventStaff.GrantInput{Email: "late@x.test", Role: rights.RoleEventJury, Until: until})
	require.NoError(t, err)
	_, err = f.uc.GrantStaff(ctx, f.event.ID, eventStaff.GrantInput{Email: "late@x.test", Role: rights.RoleEventTaskAuthor})
	require.NoError(t, err)
	require.Equal(t, 2, f.invitations())

	// Another person signing in claims nothing; an account that is not confirmed claims nothing either.
	other := f.user("other@x.test", "active", "user")
	require.NoError(t, f.uc.ClaimInvitations(context.Background(), other))
	require.Equal(t, 2, f.invitations())
	unconfirmed := f.user("late@x.test", "incomplete", "user")
	require.NoError(t, f.uc.ClaimInvitations(context.Background(), unconfirmed))
	require.Equal(t, 2, f.invitations())
	f.exec(`UPDATE users SET status = 'active' WHERE id = $1`, unconfirmed)

	require.NoError(t, f.uc.ClaimInvitations(context.Background(), unconfirmed))
	require.Equal(t, 0, f.invitations())
	require.Equal(t, 2, f.closedAs("claimed"))
	require.Equal(t, map[string]bool{"event_jury": true, "event_task_author": true}, f.roles(unconfirmed))
	require.True(t, f.holds(unconfirmed, rights.EventVerdictsDecide))
	var granter uuid.UUID
	var end *time.Time
	require.NoError(t, f.db.Pool.QueryRow(context.Background(), `SELECT granted_by, expires_at FROM event_access_grants WHERE subject_id = $1 AND role_key = 'event_jury'`, unconfirmed).Scan(&granter, &end))
	require.Equal(t, f.owner, granter)
	require.NotNil(t, end)
	require.WithinDuration(t, *until, *end, time.Second)
	require.Equal(t, 2, f.scalar(`SELECT count(*) FROM signal_outbox WHERE signal_type = 'event.manager.assigned'`))
	require.Equal(t, 2, f.scalar(`SELECT count(*) FROM event_journal WHERE event_id = $1 AND action = 'staff.set' AND object_id = $2 AND (after->>'invited')::boolean`, f.event.ID, unconfirmed))
	// Signing in again changes nothing.
	require.NoError(t, f.uc.ClaimInvitations(context.Background(), unconfirmed))
	require.Equal(t, 2, f.scalar(`SELECT count(*) FROM event_access_grants WHERE subject_id = $1`, unconfirmed))
}

func TestClaim_WhatIsNotClaimed(t *testing.T) {
	f := newFixture(t)
	ctx := f.as(f.owner)
	for _, a := range []string{"old@x.test", "withdrawn@x.test", "player@x.test"} {
		_, err := f.uc.GrantStaff(ctx, f.event.ID, eventStaff.GrantInput{Email: a, Role: rights.RoleEventJury})
		require.NoError(t, err)
	}
	// Past its 14 days.
	f.exec(`UPDATE event_staff_invitations SET valid_until = now() - interval '1 minute' WHERE email = 'old@x.test'`)
	oldUser := f.user("old@x.test", "active", "user")
	require.NoError(t, f.uc.ClaimInvitations(context.Background(), oldUser))
	require.Empty(t, f.roles(oldUser))
	l, err := f.uc.ListStaff(ctx, f.event.ID)
	require.NoError(t, err)
	require.True(t, f.itemFor(ctx, rights.RoleEventJury, "old@x.test").Expired)
	_ = l

	// Withdrawn by the inviter.
	inv := f.itemFor(ctx, rights.RoleEventJury, "withdrawn@x.test")
	require.NoError(t, f.uc.RemoveStaff(ctx, f.event.ID, inv.ID))
	withdrawn := f.user("withdrawn@x.test", "active", "user")
	require.NoError(t, f.uc.ClaimInvitations(context.Background(), withdrawn))
	require.Empty(t, f.roles(withdrawn))
	require.Equal(t, 1, f.closedAs("withdrawn"))

	// The address became an approved participant meanwhile: staff and participants exclude each other.
	player := f.user("player@x.test", "active", "user")
	f.exec(`INSERT INTO event_participants (event_id, user_id, status, created_at) VALUES ($1, $2, 2, now())`, f.event.ID, player)
	require.NoError(t, f.uc.ClaimInvitations(context.Background(), player))
	require.Empty(t, f.roles(player))
	require.Equal(t, 1, f.closedAs("refused"))
	require.Contains(t, f.journalActions(), "staff.invited")
	require.Contains(t, f.journalActions(), "staff.invitation_withdrawn")
}

// The moderator and the observer are made by the old model when the address signs in, as the person who invited them.
func TestClaim_ARoleOfTheOldModel(t *testing.T) {
	f := newFixture(t)
	ctx := f.as(f.owner)
	_, err := f.uc.GrantStaff(ctx, f.event.ID, eventStaff.GrantInput{Email: "mod@x.test", Role: rights.RoleEventModerator})
	require.NoError(t, err)
	mod := f.user("mod@x.test", "active", "user")
	require.NoError(t, f.uc.ClaimInvitations(context.Background(), mod))
	require.Equal(t, 1, f.scalar(`SELECT count(*) FROM (SELECT event_id, subject_id AS user_id, CASE role_key WHEN 'event_owner' THEN 0 WHEN 'event_moderator' THEN 1 WHEN 'event_observer' THEN 2 END AS role FROM event_access_grants WHERE subject_type = 'user' AND role_key IN ('event_owner', 'event_moderator', 'event_observer')) held WHERE event_id = $1 AND user_id = $2 AND role = 1`, f.event.ID, mod))
	require.True(t, f.roles(mod)["event_moderator"])
	require.Equal(t, 1, f.closedAs("claimed"))
}

// The end of an invitation is changed, and an invitation is withdrawn, by who may change the staff.
func TestInvitation_ChangeEndAndWithdraw(t *testing.T) {
	f := newFixture(t)
	ctx := f.as(f.owner)
	manager := f.user("manager@x.test", "active", "user")
	f.grantRow(f.event.ID, manager, "event_manager", nil)
	_, err := f.uc.GrantStaff(ctx, f.event.ID, eventStaff.GrantInput{Email: "late@x.test", Role: rights.RoleEventJury})
	require.NoError(t, err)
	inv := f.itemFor(ctx, rights.RoleEventJury, "late@x.test")
	// A manager appoints no jury, so changes no end of its invitation either; the owner does.
	requireErr(t, f.uc.ChangeUntil(f.as(manager), f.event.ID, inv.ID, future(time.Hour)), accessGroupModel.ErrNotHeld)
	require.NoError(t, f.uc.ChangeUntil(ctx, f.event.ID, inv.ID, future(time.Hour)))
	require.NotNil(t, f.itemFor(ctx, rights.RoleEventJury, "late@x.test").Until)
	// An observer-level reader cannot withdraw.
	obs := f.user("obs@x.test", "active", "user")
	f.makeManager(2, obs)
	requireErr(t, f.uc.RemoveStaff(f.as(obs), f.event.ID, inv.ID), accessGroupModel.ErrNotHeld)
	requireErr(t, f.uc.RemoveStaff(f.as(manager), f.event.ID, inv.ID), accessGroupModel.ErrNotHeld)
	require.NoError(t, f.uc.RemoveStaff(ctx, f.event.ID, inv.ID))
	require.Equal(t, 0, f.invitations())
	// A row that is gone, and one that never was.
	requireErr(t, f.uc.RemoveStaff(ctx, f.event.ID, inv.ID), eventStaffModel.ErrStaffNotFound)
	requireErr(t, f.uc.RemoveStaff(ctx, f.event.ID, uuid.Must(uuid.NewV4())), eventStaffModel.ErrStaffNotFound)
}

// The migration goes down and up again over a database that holds invitations and their journal rows.
func TestMigration0287RoundTrip(t *testing.T) {
	f := newFixture(t)
	_, err := f.uc.GrantStaff(f.as(f.owner), f.event.ID, eventStaff.GrantInput{Email: "late@x.test", Role: rights.RoleEventJury})
	require.NoError(t, err)
	dir := "../../delivery/repository/postgres/migrations/"
	down, err := os.ReadFile(dir + "0287_event_staff_invitations.down.sql")
	require.NoError(t, err)
	up, err := os.ReadFile(dir + "0287_event_staff_invitations.up.sql")
	require.NoError(t, err)
	_, err = f.db.Pool.Exec(context.Background(), string(down))
	require.NoError(t, err)
	require.Equal(t, 0, f.scalar(`SELECT count(*) FROM access_grant_log WHERE action = 'invite'`))
	_, err = f.db.Pool.Exec(context.Background(), string(up))
	require.NoError(t, err)
	require.Equal(t, 0, f.invitations())
}

// An invitation does not outlive the rights of its author: when the address signs in, the author must still hold the staff
// key and be able to give the role; otherwise the invitation is refused and the journal says so. Nothing is granted "as the
// person themself".
func TestClaim_AnInvitationDoesNotOutliveItsAuthor(t *testing.T) {
	f := newFixture(t)
	manager := f.user("manager@x.test", "active", "user")
	f.grantRow(f.event.ID, manager, "event_manager", nil)
	for _, a := range []string{"one@x.test", "two@x.test", "three@x.test"} {
		_, err := f.uc.GrantStaff(f.as(manager), f.event.ID, eventStaff.GrantInput{Email: a, Role: rights.RoleEventAnalyst})
		require.NoError(t, err)
	}
	_, err := f.uc.GrantStaff(f.as(manager), f.event.ID, eventStaff.GrantInput{Email: "mod@x.test", Role: rights.RoleEventModerator})
	require.NoError(t, err)
	// The manager is removed: their invitations die with their right.
	require.NoError(t, f.uc.RemoveStaff(f.as(f.owner), f.event.ID, f.itemFor(f.as(f.owner), rights.RoleEventManager, "manager@x.test").ID))
	one := f.user("one@x.test", "active", "user")
	require.NoError(t, f.uc.ClaimInvitations(context.Background(), one))
	require.Empty(t, f.roles(one))
	mod := f.user("mod@x.test", "active", "user")
	require.NoError(t, f.uc.ClaimInvitations(context.Background(), mod))
	require.Empty(t, f.roles(mod))
	require.Equal(t, 0, f.scalar(`SELECT count(*) FROM (SELECT event_id, subject_id AS user_id, CASE role_key WHEN 'event_owner' THEN 0 WHEN 'event_moderator' THEN 1 WHEN 'event_observer' THEN 2 END AS role FROM event_access_grants WHERE subject_type = 'user' AND role_key IN ('event_owner', 'event_moderator', 'event_observer')) held WHERE user_id = $1`, mod))
	require.Equal(t, 2, f.closedAs("refused"))
	require.Equal(t, 2, f.scalar(`SELECT count(*) FROM event_journal WHERE event_id = $1 AND action = 'staff.invitation_refused'`, f.event.ID))

	// The author is gone altogether.
	f.exec(`DELETE FROM users WHERE id = $1`, manager)
	two := f.user("two@x.test", "active", "user")
	require.NoError(t, f.uc.ClaimInvitations(context.Background(), two))
	require.Empty(t, f.roles(two))
	require.Equal(t, 3, f.closedAs("refused"))

	// An author who still holds the right is honoured (the owner's invitation is claimed as before).
	_, err = f.uc.GrantStaff(f.as(f.owner), f.event.ID, eventStaff.GrantInput{Email: "four@x.test", Role: rights.RoleEventJury})
	require.NoError(t, err)
	four := f.user("four@x.test", "active", "user")
	require.NoError(t, f.uc.ClaimInvitations(context.Background(), four))
	require.True(t, f.roles(four)["event_jury"])
}

// The route writes to any address, so it is limited: a cap of invitations that wait in one event, and a pause before the
// same address gets a second letter. Both answer with a clear 429.
func TestInvite_TheLimits(t *testing.T) {
	f := newFixture(t)
	uc := eventStaff.New(eventStaff.Dependencies{
		Repo: f.db.Queries, UoW: postgres.NewUnitOfWorker[eventStaff.Repository](postgres.NewUoWFactory(f.db.Pool)), Rights: f.rights, Old: f.old,
		Mail: f.mail, EventDomain: "events.test", MaxOpenInvitations: 3, InvitationPause: time.Hour,
	})
	ctx := f.as(f.owner)
	invite := func(addr string, role string) error {
		_, err := uc.GrantStaff(ctx, f.event.ID, eventStaff.GrantInput{Email: addr, Role: role})
		return err
	}
	require.NoError(t, invite("a@x.test", rights.RoleEventJury))
	// The same address again, within the pause, for any role: no second letter.
	requireErr(t, invite("a@x.test", rights.RoleEventJury), eventStaffModel.ErrInvitationTooSoon)
	requireErr(t, invite("a@x.test", rights.RoleEventAnalyst), eventStaffModel.ErrInvitationTooSoon)
	require.Len(t, f.mail.sent, 1)
	// Withdrawing and inviting at once does not get round the pause.
	require.NoError(t, uc.RemoveStaff(ctx, f.event.ID, f.itemFor(ctx, rights.RoleEventJury, "a@x.test").ID))
	requireErr(t, invite("a@x.test", rights.RoleEventJury), eventStaffModel.ErrInvitationTooSoon)
	require.Len(t, f.mail.sent, 1)
	// The pause passes.
	f.exec(`UPDATE event_staff_invitations SET mailed_at = now() - interval '2 hours', created_at = now() - interval '2 hours' WHERE email = 'a@x.test'`)
	f.exec(`UPDATE event_staff_letter_attempts SET attempted_at = now() - interval '2 hours' WHERE email = 'a@x.test'`)
	require.NoError(t, invite("a@x.test", rights.RoleEventJury))
	require.Len(t, f.mail.sent, 2)
	// The cap: three wait, a fourth address is refused until one is withdrawn.
	require.NoError(t, invite("b@x.test", rights.RoleEventJury))
	require.NoError(t, invite("c@x.test", rights.RoleEventJury))
	requireErr(t, invite("d@x.test", rights.RoleEventJury), eventStaffModel.ErrTooManyInvitations)
	require.Len(t, f.mail.sent, 4)
	require.NoError(t, uc.RemoveStaff(ctx, f.event.ID, f.itemFor(ctx, rights.RoleEventJury, "c@x.test").ID))
	require.NoError(t, invite("d@x.test", rights.RoleEventJury))
	// A person with an account is not a letter and is not limited.
	for i := 0; i < 5; i++ {
		f.user(fmt.Sprintf("p%d@x.test", i), "active", "user")
		require.NoError(t, invite(fmt.Sprintf("p%d@x.test", i), rights.RoleEventAnalyst))
	}
}

// The rules about who a role may be given to hold whatever the status of the account and also when the invitation is claimed:
// a blocked or unconfirmed owner is refused as an active one (and the answer does not say the account is blocked), a moderator
// made an observer needs the delete key, and a person who became the owner after the invitation gets nothing from it.
func TestInvite_TheRulesAboutThePersonHoldForAnyAccountAndAtTheClaim(t *testing.T) {
	f := newFixture(t)
	ctx := f.as(f.owner)
	f.exec(`UPDATE users SET status = 'blocked' WHERE id = $1`, f.owner)
	for _, role := range []string{rights.RoleEventModerator, rights.RoleEventObserver, rights.RoleEventManager} {
		requireErr(t, f.give(f.givingManager(), "owner@x.test", role, nil), eventStaffModel.ErrOwnerProtected)
	}
	requireErr(t, f.give(f.givingManager(), "owner@x.test", rights.RoleEventModerator, nil), eventStaffModel.ErrOwnerProtected)
	require.Equal(t, 0, f.invitations())
	f.exec(`UPDATE users SET status = 'active' WHERE id = $1`, f.owner)

	// A blocked moderator made an observer by somebody without the delete key.
	mod := f.user("mod@x.test", "active", "user")
	require.NoError(t, f.give(ctx, "mod@x.test", rights.RoleEventModerator, nil))
	f.exec(`UPDATE users SET status = 'blocked' WHERE id = $1`, mod)
	limited := f.withoutDeleteKey()
	_, err := limited.GrantStaff(ctx, f.event.ID, eventStaff.GrantInput{Email: "mod@x.test", Role: rights.RoleEventObserver})
	requireErr(t, err, accessGroupModel.ErrNotHeld)
	require.Equal(t, 0, f.invitations())
	require.Equal(t, 1, f.scalar(`SELECT count(*) FROM (SELECT event_id, subject_id AS user_id, CASE role_key WHEN 'event_owner' THEN 0 WHEN 'event_moderator' THEN 1 WHEN 'event_observer' THEN 2 END AS role FROM event_access_grants WHERE subject_type = 'user' AND role_key IN ('event_owner', 'event_moderator', 'event_observer')) held WHERE user_id = $1 AND role = 1`, mod))

	// An invitation made before the address became the owner is refused at the claim; so is a live moderator invited as an
	// observer by an author without the delete key.
	_, err = f.uc.GrantStaff(ctx, f.event.ID, eventStaff.GrantInput{Email: "late-owner@x.test", Role: rights.RoleEventAnalyst})
	require.NoError(t, err)
	_, err = limited.GrantStaff(ctx, f.event.ID, eventStaff.GrantInput{Email: "late-mod@x.test", Role: rights.RoleEventObserver})
	require.NoError(t, err)
	lateOwner := f.user("late-owner@x.test", "active", "user")
	f.exec(`DELETE FROM event_access_grants WHERE event_id = $1 AND role_key = 'event_owner'`, f.event.ID)
	f.exec(`INSERT INTO event_access_grants (event_id, subject_type, subject_id, role_key) VALUES ($1, 'user', $2, 'event_owner')`, f.event.ID, lateOwner)
	require.NoError(t, f.uc.ClaimInvitations(context.Background(), lateOwner))
	require.False(t, f.roles(lateOwner)["event_analyst"])
	lateMod := f.user("late-mod@x.test", "active", "user")
	f.exec(`INSERT INTO event_access_grants (event_id, subject_type, subject_id, role_key) VALUES ($1, 'user', $2, 'event_moderator')`, f.event.ID, lateMod)
	require.NoError(t, limited.ClaimInvitations(context.Background(), lateMod))
	require.False(t, f.roles(lateMod)["event_observer"])
	require.Equal(t, 2, f.closedAs("refused"))
}

// The pause is read from the attempt, which is stamped inside the locked transaction before the letter: two requests at once,
// a letter that failed, and a withdrawal followed by a new invitation do not get round it.
func TestInvite_ThePauseCountsTheAttemptNotTheDelivery(t *testing.T) {
	f := newFixture(t)
	uc := eventStaff.New(eventStaff.Dependencies{
		Repo: f.db.Queries, UoW: postgres.NewUnitOfWorker[eventStaff.Repository](postgres.NewUoWFactory(f.db.Pool)), Rights: f.rights, Old: f.old,
		Mail: f.mail, EventDomain: "events.test", InvitationPause: time.Hour,
	})
	ctx := f.as(f.owner)
	invite := func(addr string) error {
		_, err := uc.GrantStaff(ctx, f.event.ID, eventStaff.GrantInput{Email: addr, Role: rights.RoleEventJury})
		return err
	}
	// Two at once: one letter, one refusal.
	errs := make([]error, 2)
	var wg sync.WaitGroup
	for i := range errs {
		wg.Add(1)
		go func() { defer wg.Done(); errs[i] = invite("both@x.test") }()
	}
	wg.Wait()
	refused := 0
	for _, err := range errs {
		if err != nil {
			requireErr(t, err, eventStaffModel.ErrInvitationTooSoon)
			refused++
		}
	}
	require.Equal(t, 1, refused)
	require.Len(t, f.mail.sent, 1)
	// A letter that failed still counts as an attempt.
	f.mail.fail = true
	require.NoError(t, invite("failing@x.test"))
	f.mail.fail = false
	requireErr(t, invite("failing@x.test"), eventStaffModel.ErrInvitationTooSoon)
	// Withdrawn and invited again, also after a failed letter.
	require.NoError(t, uc.RemoveStaff(ctx, f.event.ID, f.itemFor(ctx, rights.RoleEventJury, "failing@x.test").ID))
	requireErr(t, invite("failing@x.test"), eventStaffModel.ErrInvitationTooSoon)
	require.Len(t, f.mail.sent, 1)
}

// One address gets at most five letters in 24 hours over ALL events, whoever invites, renewals included (attempts, not
// invitations). The refusal is the one of the ordinary pause, so it does not tell that another event wrote to the address.
func TestInvite_AnAddressGetsFiveLettersADayFromAllEvents(t *testing.T) {
	f := newFixture(t)
	other := f.event2("other")
	f.exec(`INSERT INTO event_access_grants (event_id, subject_id, role_key, granted_at) VALUES ($1, $2, 'event_owner', now())`, other.ID, f.owner)
	ctx := f.as(f.owner)
	invite := func(event uuid.UUID, addr string) error {
		_, err := f.uc.GrantStaff(ctx, event, eventStaff.GrantInput{Email: addr, Role: rights.RoleEventJury})
		return err
	}
	// Three attempts in one event (the same invitation renewed twice), two in the other.
	for i := 0; i < 3; i++ {
		require.NoError(t, invite(f.event.ID, "victim@x.test"))
	}
	require.NoError(t, invite(other.ID, "victim@x.test"))
	require.NoError(t, invite(other.ID, "victim@x.test"))
	require.Len(t, f.mail.sent, 5)
	// The sixth, in either event, gets the answer of the pause.
	pause := invite(f.event.ID, "victim@x.test")
	requireErr(t, pause, eventStaffModel.ErrInvitationTooSoon)
	require.Equal(t, pause, invite(other.ID, "victim@x.test"))
	require.Len(t, f.mail.sent, 5)
	// Another address is not touched, and a day later the address is free again.
	require.NoError(t, invite(f.event.ID, "bystander@x.test"))
	f.exec(`UPDATE event_staff_letter_attempts SET attempted_at = now() - interval '25 hours' WHERE email = 'victim@x.test'`)
	require.NoError(t, invite(f.event.ID, "victim@x.test"))
}

// An event writes at most 50 letters an hour (the number is set here), counting every attempt, the withdrawn invitations too.
func TestInvite_AnEventWritesALimitedNumberOfLettersAnHour(t *testing.T) {
	f := newFixture(t)
	uc := eventStaff.New(eventStaff.Dependencies{
		Repo: f.db.Queries, UoW: postgres.NewUnitOfWorker[eventStaff.Repository](postgres.NewUoWFactory(f.db.Pool)), Rights: f.rights, Old: f.old,
		Mail: f.mail, EventDomain: "events.test", InvitationPause: -1, EventLetters: 3,
	})
	ctx := f.as(f.owner)
	for i := 0; i < 3; i++ {
		_, err := uc.GrantStaff(ctx, f.event.ID, eventStaff.GrantInput{Email: fmt.Sprintf("a+%d@x.test", i), Role: rights.RoleEventJury})
		require.NoError(t, err)
		require.NoError(t, uc.RemoveStaff(ctx, f.event.ID, f.itemFor(ctx, rights.RoleEventJury, fmt.Sprintf("a+%d@x.test", i)).ID))
	}
	_, err := uc.GrantStaff(ctx, f.event.ID, eventStaff.GrantInput{Email: "d@x.test", Role: rights.RoleEventJury})
	requireErr(t, err, eventStaffModel.ErrTooManyInvitations)
	require.Len(t, f.mail.sent, 3)
	f.exec(`UPDATE event_staff_letter_attempts SET attempted_at = now() - interval '2 hours'`)
	_, err = uc.GrantStaff(ctx, f.event.ID, eventStaff.GrantInput{Email: "d@x.test", Role: rights.RoleEventJury})
	require.NoError(t, err)
}
