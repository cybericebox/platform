package eventStaff_test

import (
	"context"
	"sync"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/backend/internal/authz"
	accessGroupModel "github.com/cybericebox/backend/internal/model/accessGroup"
	eventStaffModel "github.com/cybericebox/backend/internal/model/eventStaff"
	"github.com/cybericebox/backend/internal/useCase/eventStaff"
	errpkg "github.com/cybericebox/backend/pkg/err"
)

func (f *fixture) give(ctx context.Context, mail string, role authz.RoleName, until *time.Time) error {
	_, err := f.uc.GrantStaff(ctx, f.event.ID, eventStaff.GrantInput{Email: mail, Role: role, Until: until})
	return err
}

func future(d time.Duration) *time.Time { t := time.Now().Add(d).UTC(); return &t }

func requireErr(t *testing.T, err error, want errpkg.ErrorCreator) {
	t.Helper()
	require.Error(t, err)
	require.ErrorIs(t, err, want.Err())
}

// The owner gives the jury role though the owner does not hold event.verdicts.decide: the one exception of the delegation rule.
// The manager does not: only the owner and a platform holder of events.staff.update appoint a jury (a juror of the manager's own
// would take the decisions from the organisers), and only they remove one. The moderator holds no staff key at all.
func TestGrant_OnlyTheOwnerAndAPlatformHolderAppointTheJury(t *testing.T) {
	f := newFixture(t)
	manager := f.user("manager@x.test", "active", "user")
	f.grantRow(f.event.ID, manager, "event_manager", nil)
	moderator := f.user("mod@x.test", "active", "user")
	f.makeManager(1, moderator)
	juror1 := f.user("j1@x.test", "active", "user")
	juror2 := f.user("j2@x.test", "active", "user")
	admin := f.user("admin@x.test", "active", "admin")

	require.False(t, f.holds(f.owner, authz.EventVerdictsDecide), "the owner does not hold the verdict key by default")
	require.NoError(t, f.give(f.as(f.owner), "j1@x.test", authz.EventJury, nil))
	require.True(t, f.holds(juror1, authz.EventVerdictsDecide))
	require.False(t, f.holds(f.owner, authz.EventVerdictsDecide), "giving the role does not give it to the giver")

	// A manager holds the staff key and still gives no jury, to a person or by an invitation; nor does anybody else who is not the owner.
	requireErr(t, f.give(f.as(manager), "j2@x.test", authz.EventJury, nil), accessGroupModel.ErrNotHeld)
	requireErr(t, f.give(f.as(manager), "new@x.test", authz.EventJury, nil), accessGroupModel.ErrNotHeld)
	requireErr(t, f.give(f.as(moderator), "j2@x.test", authz.EventJury, nil), accessGroupModel.ErrNotHeld)
	requireErr(t, f.give(f.as(juror1), "j2@x.test", authz.EventJury, nil), accessGroupModel.ErrNotHeld)
	require.False(t, f.holds(juror2, authz.EventVerdictsDecide))
	require.Zero(t, f.invitations())

	// The page does not offer it to the manager, and a manager removes no juror, changes no end and cannot take the role by group.
	l, err := f.uc.ListStaff(f.as(manager), f.event.ID)
	require.NoError(t, err)
	for _, r := range l.Roles {
		if r.Role == authz.EventJury {
			require.False(t, r.Grantable, "the jury is offered to a manager")
		}
	}
	item := f.itemFor(f.as(f.owner), authz.EventJury, "j1@x.test")
	require.NotNil(t, item)
	requireErr(t, f.uc.RemoveStaff(f.as(manager), f.event.ID, item.ID), accessGroupModel.ErrNotHeld)
	requireErr(t, f.uc.ChangeUntil(f.as(manager), f.event.ID, item.ID, future(time.Hour)), accessGroupModel.ErrNotHeld)
	require.True(t, f.holds(juror1, authz.EventVerdictsDecide))

	// A platform holder of events.staff.update appoints and removes it.
	require.NoError(t, f.give(f.as(admin), "j2@x.test", authz.EventJury, nil))
	require.True(t, f.holds(juror2, authz.EventVerdictsDecide))
	require.NoError(t, f.uc.RemoveStaff(f.as(admin), f.event.ID, f.itemFor(f.as(f.owner), authz.EventJury, "j2@x.test").ID))
	require.NoError(t, f.uc.RemoveStaff(f.as(f.owner), f.event.ID, item.ID))
}

// The exception covers the jury role only: a role the giver does not fully hold is refused, and so is the owner role.
func TestGrant_TheDelegationRuleRefusesARoleTheGiverDoesNotHold(t *testing.T) {
	f := newFixture(t)
	admin := f.user("admin@x.test", "active", "admin")
	f.user("target@x.test", "active", "user")
	// The platform admin holds the keys that events.write reaches, not the keys that change an event's settings: the
	// admin gives the jury (the exception) and not the manager role.
	require.NoError(t, f.give(f.as(admin), "target@x.test", authz.EventJury, nil))
	requireErr(t, f.give(f.as(admin), "target@x.test", authz.EventManager, nil), accessGroupModel.ErrNotHeld)
	requireErr(t, f.give(f.as(f.owner), "target@x.test", authz.EventOwner, nil), eventStaffModel.ErrRoleNotOffered)
	requireErr(t, f.give(f.as(f.owner), "target@x.test", authz.SuperAdmin, nil), eventStaffModel.ErrRoleNotOffered)
	requireErr(t, f.give(f.as(f.owner), "target@x.test", authz.RoleName("event_nothing"), nil), eventStaffModel.ErrRoleNotOffered)
	require.Equal(t, 0, f.scalar(`SELECT count(*) FROM event_access_grants WHERE role_key IN ('event_owner','event_manager') AND subject_id = (SELECT id FROM users WHERE email='target@x.test')`))
}

// Nobody changes their own roles; the owner may give the jury role to themself and the journal says so.
func TestGrant_OwnRoles(t *testing.T) {
	f := newFixture(t)
	manager := f.user("manager@x.test", "active", "user")
	f.grantRow(f.event.ID, manager, "event_manager", nil)
	ownerCtx, managerCtx := f.as(f.owner), f.as(manager)

	requireErr(t, f.give(managerCtx, "manager@x.test", authz.EventJury, nil), accessGroupModel.ErrNotHeld)
	requireErr(t, f.give(managerCtx, "manager@x.test", authz.EventManager, nil), eventStaffModel.ErrOwnAccess)
	requireErr(t, f.give(ownerCtx, "owner@x.test", authz.EventManager, nil), eventStaffModel.ErrOwnerProtected)

	require.NoError(t, f.give(ownerCtx, "owner@x.test", authz.EventJury, nil))
	require.True(t, f.holds(f.owner, authz.EventVerdictsDecide))
	var self bool
	require.NoError(t, f.db.Pool.QueryRow(context.Background(), `SELECT (after->>'self')::boolean FROM event_journal WHERE event_id = $1 AND action = 'staff.set' AND object_id = $2`, f.event.ID, f.owner).Scan(&self))
	require.True(t, self, "the journal records that the owner gave the role to themself")

	// Taking the role from oneself is the owner's too, never the manager's.
	item := f.itemFor(f.as(f.owner), authz.EventJury, "owner@x.test")
	require.NotNil(t, item)
	require.True(t, item.Self)
	require.NoError(t, f.uc.RemoveStaff(f.as(f.owner), f.event.ID, item.ID))
	require.False(t, f.holds(f.owner, authz.EventVerdictsDecide))
}

// The owner changes only by the transfer of ownership.
func TestOwnerRowIsNotChangedHere(t *testing.T) {
	f := newFixture(t)
	manager := f.user("manager@x.test", "active", "user")
	f.grantRow(f.event.ID, manager, "event_manager", nil)
	var ownerGrant uuid.UUID
	require.NoError(t, f.db.Pool.QueryRow(context.Background(), `SELECT id FROM event_access_grants WHERE event_id = $1 AND role_key = 'event_owner'`, f.event.ID).Scan(&ownerGrant))
	requireErr(t, f.uc.RemoveStaff(f.as(manager), f.event.ID, ownerGrant), eventStaffModel.ErrOwnerProtected)
	requireErr(t, f.uc.ChangeUntil(f.as(manager), f.event.ID, ownerGrant, future(time.Hour)), eventStaffModel.ErrOwnerProtected)
	requireErr(t, f.uc.RemoveStaff(f.as(f.owner), f.event.ID, ownerGrant), eventStaffModel.ErrOwnerProtected)
	require.Equal(t, 1, f.scalar(`SELECT count(*) FROM event_access_grants WHERE event_id = $1 AND role_key = 'event_owner'`, f.event.ID))
}

// An approved participant of the event cannot become staff, and an invited address that became a participant is refused when it signs in.
func TestGrant_AnApprovedParticipantCannotBecomeStaff(t *testing.T) {
	f := newFixture(t)
	p := f.user("player@x.test", "active", "user")
	f.exec(`INSERT INTO event_participants (event_id, user_id, status, created_at) VALUES ($1, $2, 2, now())`, f.event.ID, p)
	requireErr(t, f.give(f.as(f.owner), "player@x.test", authz.EventJury, nil), accessGroupModel.ErrParticipantConflict)
	requireErr(t, f.give(f.as(f.owner), "player@x.test", authz.EventModerator, nil), accessGroupModel.ErrParticipantConflict)
	require.Equal(t, 0, f.scalar(`SELECT count(*) FROM event_access_grants WHERE subject_id = $1`, p))
	require.Equal(t, 0, f.scalar(`SELECT count(*) FROM event_managers WHERE user_id = $1`, p))
}

func TestGrant_BadInput(t *testing.T) {
	f := newFixture(t)
	f.user("target@x.test", "active", "user")
	ctx := f.as(f.owner)
	requireErr(t, f.give(ctx, "not an address", authz.EventJury, nil), eventStaffModel.ErrEmailInvalid)
	requireErr(t, f.give(ctx, "", authz.EventJury, nil), eventStaffModel.ErrEmailInvalid)
	requireErr(t, f.give(ctx, "target@x.test", authz.EventJury, future(-time.Hour)), accessGroupModel.ErrExpiryInvalid)
	// The roles of the old model have no end date yet.
	requireErr(t, f.give(ctx, "target@x.test", authz.EventModerator, future(time.Hour)), eventStaffModel.ErrUntilUnsupported)
	requireErr(t, f.give(ctx, "target@x.test", authz.EventObserver, future(time.Hour)), eventStaffModel.ErrUntilUnsupported)
	// Another person's session, an event that does not exist, a caller who is nobody here.
	_, err := f.uc.GrantStaff(ctx, uuid.Must(uuid.NewV4()), eventStaff.GrantInput{Email: "target@x.test", Role: authz.EventJury})
	requireErr(t, err, accessGroupModel.ErrNotHeld)
	_, err = f.uc.GrantStaff(context.Background(), f.event.ID, eventStaff.GrantInput{Email: "target@x.test", Role: authz.EventJury})
	require.Error(t, err)
}

// The moderator and the observer go through the old model: the page works for them as today, with no end date.
func TestGrant_TheRolesOfTheOldModelGoThroughEventManagers(t *testing.T) {
	f := newFixture(t)
	mod := f.user("mod@x.test", "active", "user")
	obs := f.user("obs@x.test", "active", "user")
	ctx := f.as(f.owner)
	require.NoError(t, f.give(ctx, "mod@x.test", authz.EventModerator, nil))
	require.NoError(t, f.give(ctx, "obs@x.test", authz.EventObserver, nil))
	require.Equal(t, 1, f.scalar(`SELECT count(*) FROM event_managers WHERE event_id = $1 AND user_id = $2 AND role = 1`, f.event.ID, mod))
	require.Equal(t, 1, f.scalar(`SELECT count(*) FROM event_managers WHERE event_id = $1 AND user_id = $2 AND role = 2`, f.event.ID, obs))
	require.True(t, f.roles(mod)["event_moderator"], "the mirror trigger made the grant")

	l, err := f.uc.ListStaff(ctx, f.event.ID)
	require.NoError(t, err)
	require.Equal(t, "gate", l.Mode)
	for _, it := range l.Items {
		if it.Role == authz.EventModerator || it.Role == authz.EventObserver || it.Role == authz.EventOwner {
			require.Equal(t, eventStaff.EffectNow, it.Effect, it.Role)
		}
	}
	requireErr(t, f.uc.ChangeUntil(ctx, f.event.ID, f.itemFor(ctx, authz.EventModerator, "mod@x.test").ID, future(time.Hour)), eventStaffModel.ErrUntilUnsupported)
	require.NoError(t, f.uc.RemoveStaff(ctx, f.event.ID, f.itemFor(ctx, authz.EventModerator, "mod@x.test").ID))
	require.Equal(t, 0, f.scalar(`SELECT count(*) FROM event_managers WHERE event_id = $1 AND user_id = $2`, f.event.ID, mod))
}

// The other roles are stored and the page says they act later; the jury also changes who decides now.
func TestList_TheEffectOfARoleInTheGateMode(t *testing.T) {
	f := newFixture(t)
	f.user("j@x.test", "active", "user")
	ctx := f.as(f.owner)
	l, err := f.uc.ListStaff(ctx, f.event.ID)
	require.NoError(t, err)
	require.False(t, l.JuryDecides)
	require.True(t, l.CanChange)
	require.NoError(t, f.give(ctx, "j@x.test", authz.EventJury, future(24*time.Hour)))
	l, err = f.uc.ListStaff(ctx, f.event.ID)
	require.NoError(t, err)
	require.True(t, l.JuryDecides)
	jury := f.itemFor(ctx, authz.EventJury, "j@x.test")
	require.NotNil(t, jury)
	require.Equal(t, eventStaff.EffectNow, jury.Effect, "the jury acts in the gate mode: the page of the jury and the decision")
	require.NotNil(t, jury.Until)
	require.Equal(t, eventStaff.KindPerson, jury.Kind)
	byRole := map[authz.RoleName]eventStaff.OfferedRole{}
	for _, r := range l.Roles {
		byRole[r.Role] = r
	}
	require.NotContains(t, byRole, authz.EventOwner)
	require.True(t, byRole[authz.EventJury].Grantable)
	require.Equal(t, eventStaff.EffectNow, byRole[authz.EventModerator].Effect)
	require.Equal(t, eventStaff.EffectNow, byRole[authz.EventJury].Effect)
	require.Equal(t, eventStaff.EffectLater, byRole[authz.EventTaskAuthor].Effect)
}

func TestEffectOf(t *testing.T) {
	for _, c := range []struct {
		mode  authz.Mode
		role  authz.RoleName
		group bool
		want  string
	}{
		{authz.ModeGate, authz.EventModerator, false, eventStaff.EffectNow},
		{authz.ModeGate, authz.EventObserver, false, eventStaff.EffectNow},
		{authz.ModeGate, authz.EventOwner, false, eventStaff.EffectNow},
		{authz.ModeGate, authz.EventJury, false, eventStaff.EffectNow},
		{authz.ModeGate, authz.EventJury, true, eventStaff.EffectNow},
		{authz.ModeGate, authz.EventManager, false, eventStaff.EffectLater},
		{authz.ModeGate, authz.EventModerator, true, eventStaff.EffectLater},
		{authz.ModeCompare, authz.EventJury, false, eventStaff.EffectNow},
		{authz.ModeCompare, authz.EventTaskAuthor, false, eventStaff.EffectLater},
		{authz.ModeKeys, authz.EventJury, false, eventStaff.EffectNow},
		{authz.ModeKeys, authz.EventModerator, true, eventStaff.EffectNow},
	} {
		require.Equal(t, c.want, eventStaff.EffectOf(c.mode, c.role, c.group), "%s %s group=%v", c.mode, c.role, c.group)
	}
}

// The end of a grant: an expired grant holds nothing; the end can be moved, and ending earlier needs the delete key.
func TestUntil_AnExpiredGrantHoldsNothing(t *testing.T) {
	f := newFixture(t)
	manager := f.user("manager@x.test", "active", "user")
	past := time.Now().Add(-time.Minute)
	f.grantRow(f.event.ID, manager, "event_manager", &past)
	require.False(t, f.holds(manager, authz.EventStaffUpdate), "an expired grant is absent at once")
	requireErr(t, f.give(f.as(manager), "owner@x.test", authz.EventJury, nil), accessGroupModel.ErrNotHeld)
	_, err := f.uc.ListStaff(f.as(manager), f.event.ID)
	requireErr(t, err, accessGroupModel.ErrNotHeld)

	l, err := f.uc.ListStaff(f.as(f.owner), f.event.ID)
	require.NoError(t, err)
	row := f.itemFor(f.as(f.owner), authz.EventManager, "manager@x.test")
	require.NotNil(t, row)
	require.True(t, row.Expired)
	_ = l
}

func TestUntil_ChangeAndRemove(t *testing.T) {
	f := newFixture(t)
	f.user("j@x.test", "active", "user")
	ctx := f.as(f.owner)
	require.NoError(t, f.give(ctx, "j@x.test", authz.EventJury, nil))
	row := f.itemFor(ctx, authz.EventJury, "j@x.test")
	require.NoError(t, f.uc.ChangeUntil(ctx, f.event.ID, row.ID, future(48*time.Hour)))
	row = f.itemFor(ctx, authz.EventJury, "j@x.test")
	require.NotNil(t, row.Until)
	requireErr(t, f.uc.ChangeUntil(ctx, f.event.ID, row.ID, future(-time.Hour)), accessGroupModel.ErrExpiryInvalid)
	require.NoError(t, f.uc.ChangeUntil(ctx, f.event.ID, row.ID, nil))
	require.NoError(t, f.uc.RemoveStaff(ctx, f.event.ID, row.ID))
	require.Nil(t, f.itemFor(ctx, authz.EventJury, "j@x.test"))
	require.Equal(t, []string{"staff.set", "staff.until_changed", "staff.until_changed", "staff.removed"}, f.journalActions())
	require.Equal(t, 4, f.scalar(`SELECT count(*) FROM access_grant_log WHERE event_id = $1 AND action IN ('grant','update','revoke') AND reason <> 'event_managers'`, f.event.ID), "grant, two changes of the end, revoke")
}

// A removed person loses what they held, also in a request that began before the removal: the live streams re-check their
// reader with the access_version of their start, and an entry of the cache ends by age.
func TestRemoval_ALiveStreamLosesItsReader(t *testing.T) {
	f := newFixture(t)
	now := time.Now()
	clock := func() time.Time { return now }
	f.cache.WithMaxAge(30*time.Second, clock)
	juror := f.user("j@x.test", "active", "user")
	require.NoError(t, f.give(f.as(f.owner), "j@x.test", authz.EventJury, nil))

	var startVersion int64
	require.NoError(t, f.db.Pool.QueryRow(context.Background(), `SELECT access_version FROM users WHERE id = $1`, juror).Scan(&startVersion))
	stream := authz.Subject{UserID: juror, SignedIn: true, Version: startVersion}
	ok, err := f.ev.Check(context.Background(), stream, authz.EventScoreboardRead, authz.EventScope(f.event.ID))
	require.NoError(t, err)
	require.True(t, ok)

	require.NoError(t, f.uc.RemoveStaff(f.as(f.owner), f.event.ID, f.itemFor(f.as(f.owner), authz.EventJury, "j@x.test").ID))
	// The request of a new page carries the new version and is refused at once.
	require.False(t, f.holds(juror, authz.EventScoreboardRead))
	// The stream still carries the old one: inside the age bound it is answered from the cache, past it the grants are read again.
	now = now.Add(31 * time.Second)
	ok, err = f.ev.Check(context.Background(), stream, authz.EventScoreboardRead, authz.EventScope(f.event.ID))
	require.NoError(t, err)
	require.False(t, ok, "the stream of a removed person ends within the age bound of the cache")
}

// A change that is committed while a request waits for the lock of the event is seen: the check inside the transaction
// reads the caller as the database has them now, not as the request began.
func TestGrant_ACallerRemovedMeanwhileIsRefused(t *testing.T) {
	f := newFixture(t)
	manager := f.user("manager@x.test", "active", "user")
	f.grantRow(f.event.ID, manager, "event_manager", nil)
	f.user("j@x.test", "active", "user")
	managerCtx := f.as(manager) // the request begins here, with the version of this moment
	require.NoError(t, f.uc.RemoveStaff(f.as(f.owner), f.event.ID, f.itemFor(f.as(f.owner), authz.EventManager, "manager@x.test").ID))
	err := f.give(managerCtx, "j@x.test", authz.EventJury, nil)
	requireErr(t, err, accessGroupModel.ErrNotHeld)
	require.Equal(t, 0, f.scalar(`SELECT count(*) FROM event_access_grants WHERE role_key = 'event_jury'`))
}

// Two grants of the same role to the same person at once leave one grant, and the staff changes are written one after another.
func TestGrant_TwoGrantsAtOnce(t *testing.T) {
	f := newFixture(t)
	juror := f.user("j@x.test", "active", "user")
	ownerCtx := f.as(f.owner)
	for round := 0; round < 6; round++ {
		var wg sync.WaitGroup
		errs := make([]error, 2)
		for i, ctx := range []context.Context{ownerCtx, ownerCtx} {
			wg.Add(1)
			go func() { defer wg.Done(); errs[i] = f.give(ctx, "j@x.test", authz.EventJury, nil) }()
		}
		wg.Wait()
		require.NoError(t, errs[0])
		require.NoError(t, errs[1])
		require.Equal(t, 1, f.scalar(`SELECT count(*) FROM event_access_grants WHERE subject_id = $1 AND role_key = 'event_jury'`, juror))
		f.exec(`DELETE FROM event_access_grants WHERE subject_id = $1`, juror)
	}
}

// A grant and the approval of the same person as a participant at once: never both.
func TestGrant_AGrantAndAnApprovalAtOnce(t *testing.T) {
	f := newFixture(t)
	for round := 0; round < 6; round++ {
		mail := "p" + uuid.Must(uuid.NewV4()).String()[:8] + "@x.test"
		p := f.user(mail, "active", "user")
		var wg sync.WaitGroup
		var grantErr error
		wg.Add(2)
		go func() { defer wg.Done(); grantErr = f.give(f.as(f.owner), mail, authz.EventJury, nil) }()
		go func() {
			defer wg.Done()
			// The approval takes the lock of the person at the event, as the use case of participants does, then writes.
			tx, err := f.db.Pool.Begin(context.Background())
			require.NoError(t, err)
			defer func() { _ = tx.Rollback(context.Background()) }()
			_, err = tx.Exec(context.Background(), `SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text || ':' || $2::uuid::text, 0))`, f.event.ID, p)
			require.NoError(t, err)
			var staff bool
			require.NoError(t, tx.QueryRow(context.Background(), `SELECT EXISTS (SELECT 1 FROM event_access_grants WHERE event_id = $1 AND subject_id = $2)`, f.event.ID, p).Scan(&staff))
			if !staff {
				_, err = tx.Exec(context.Background(), `INSERT INTO event_participants (event_id, user_id, status, created_at) VALUES ($1, $2, 2, now())`, f.event.ID, p)
				require.NoError(t, err)
			}
			require.NoError(t, tx.Commit(context.Background()))
		}()
		wg.Wait()
		staff := f.scalar(`SELECT count(*) FROM event_access_grants WHERE subject_id = $1`, p)
		player := f.scalar(`SELECT count(*) FROM event_participants WHERE user_id = $1 AND status = 2`, p)
		require.False(t, staff > 0 && player > 0, "staff and participant at once (grant error: %v)", grantErr)
	}
}

// A row of a group is changed in the group; a member of a group that holds a staff role gets what the group gives and no more.
func TestGroups_NoEscalation(t *testing.T) {
	f := newFixture(t)
	member := f.user("member@x.test", "active", "user")
	f.user("target@x.test", "active", "user")
	modGroup := f.group("moderators", member)
	f.groupGrant(modGroup, f.event.ID, "event_moderator")

	// A group of moderators does not make its member able to give roles.
	require.False(t, f.holds(member, authz.EventStaffUpdate))
	requireErr(t, f.give(f.as(member), "target@x.test", authz.EventJury, nil), accessGroupModel.ErrNotHeld)

	// A group of managers does: it gives the manager role and the others, never the jury (the owner's), never the owner role, never to its member themself.
	mgrGroup := f.group("managers", member)
	f.groupGrant(mgrGroup, f.event.ID, "event_manager")
	require.True(t, f.holds(member, authz.EventStaffUpdate))
	require.NoError(t, f.give(f.as(member), "target@x.test", authz.EventAnalyst, nil))
	requireErr(t, f.give(f.as(member), "target@x.test", authz.EventJury, nil), accessGroupModel.ErrNotHeld)
	requireErr(t, f.give(f.as(member), "target@x.test", authz.EventOwner, nil), eventStaffModel.ErrRoleNotOffered)
	requireErr(t, f.give(f.as(member), "member@x.test", authz.EventAnalyst, nil), eventStaffModel.ErrOwnAccess)

	// The rows of the groups are listed and cannot be changed or removed here.
	l, err := f.uc.ListStaff(f.as(f.owner), f.event.ID)
	require.NoError(t, err)
	var groupRows []eventStaff.Item
	for _, it := range l.Items {
		if it.Kind == eventStaff.KindGroup {
			groupRows = append(groupRows, it)
			require.False(t, it.Removable)
			require.Equal(t, eventStaff.EffectLater, it.Effect)
		}
	}
	require.Len(t, groupRows, 2)
	for _, row := range groupRows {
		requireErr(t, f.uc.RemoveStaff(f.as(f.owner), f.event.ID, row.ID), eventStaffModel.ErrThroughGroup)
		requireErr(t, f.uc.ChangeUntil(f.as(f.owner), f.event.ID, row.ID, future(time.Hour)), eventStaffModel.ErrThroughGroup)
	}
	// An archived group holds nothing, so its member gives nothing.
	f.exec(`UPDATE access_groups SET archived_at = now() WHERE id = $1`, mgrGroup)
	require.False(t, f.holds(member, authz.EventStaffUpdate))
}

// A grant, a row and a list are tied to the event of the path: with the id of another event nothing is found or allowed.
func TestOtherEvents(t *testing.T) {
	f := newFixture(t)
	other := f.event2("other")
	otherOwner := f.user("other-owner@x.test", "active", "user")
	f.exec(`INSERT INTO event_managers (event_id, user_id, role, created_at) VALUES ($1, $2, 0, now())`, other.ID, otherOwner)
	f.user("j@x.test", "active", "user")
	require.NoError(t, f.give(f.as(f.owner), "j@x.test", authz.EventJury, nil))
	row := f.itemFor(f.as(f.owner), authz.EventJury, "j@x.test")

	// The owner of the other event holds the staff keys there and nowhere else.
	_, err := f.uc.ListStaff(f.as(otherOwner), f.event.ID)
	requireErr(t, err, accessGroupModel.ErrNotHeld)
	requireErr(t, f.give(f.as(otherOwner), "j@x.test", authz.EventJury, nil), accessGroupModel.ErrNotHeld)
	requireErr(t, f.uc.RemoveStaff(f.as(otherOwner), f.event.ID, row.ID), accessGroupModel.ErrNotHeld)
	// With the right to the other event, the row of this event is not found there.
	requireErr(t, f.uc.RemoveStaff(f.as(otherOwner), other.ID, row.ID), eventStaffModel.ErrStaffNotFound)
	requireErr(t, f.uc.ChangeUntil(f.as(otherOwner), other.ID, row.ID, future(time.Hour)), eventStaffModel.ErrStaffNotFound)
	require.NotNil(t, f.itemFor(f.as(f.owner), authz.EventJury, "j@x.test"))
	l, err := f.uc.ListStaff(f.as(otherOwner), other.ID)
	require.NoError(t, err)
	require.Len(t, l.Items, 1, "the other event lists its own owner only")
}

// The rule of who decides: the question the route asks.
func TestVerdictHolder(t *testing.T) {
	f := newFixture(t)
	j := f.user("j@x.test", "active", "user")
	jury, holds, err := f.uc.VerdictHolder(f.as(f.owner), f.event.ID)
	require.NoError(t, err)
	require.False(t, jury)
	require.False(t, holds)
	require.NoError(t, f.give(f.as(f.owner), "j@x.test", authz.EventJury, nil))
	jury, holds, err = f.uc.VerdictHolder(f.as(f.owner), f.event.ID)
	require.NoError(t, err)
	require.True(t, jury)
	require.False(t, holds, "the owner is not a juror")
	jury, holds, err = f.uc.VerdictHolder(f.as(j), f.event.ID)
	require.NoError(t, err)
	require.True(t, jury && holds)
	// An expired jury is no jury.
	f.exec(`UPDATE event_access_grants SET expires_at = now() - interval '1 minute' WHERE role_key = 'event_jury'`)
	jury, _, err = f.uc.VerdictHolder(f.as(f.owner), f.event.ID)
	require.NoError(t, err)
	require.False(t, jury)
}

// The owner is never demoted: whatever the role and whoever asks, the address of the owner is refused, and the old model
// (which this fake writes without any protection of its own) is never asked. Only the owner gives the jury role to themself.
func TestGrant_TheOwnerIsNeverDemoted(t *testing.T) {
	f := newFixture(t)
	f.old.unprotected = true
	manager := f.user("manager@x.test", "active", "user")
	f.grantRow(f.event.ID, manager, "event_manager", nil)
	for _, caller := range []uuid.UUID{manager, f.owner} {
		for _, role := range []authz.RoleName{authz.EventModerator, authz.EventObserver, authz.EventManager, authz.EventTaskAuthor} {
			requireErr(t, f.give(f.as(caller), "owner@x.test", role, nil), eventStaffModel.ErrOwnerProtected)
		}
	}
	// A manager gives nothing to the owner, and no jury to anybody.
	requireErr(t, f.give(f.as(manager), "owner@x.test", authz.EventJury, nil), accessGroupModel.ErrNotHeld)
	require.Equal(t, 1, f.scalar(`SELECT count(*) FROM event_managers WHERE event_id = $1 AND user_id = $2 AND role = 0`, f.event.ID, f.owner))
	require.Equal(t, 1, f.scalar(`SELECT count(*) FROM event_access_grants WHERE event_id = $1 AND subject_id = $2 AND role_key = 'event_owner'`, f.event.ID, f.owner))
	require.Equal(t, 0, f.old.calls)
	// The owner may give themself the jury role.
	require.NoError(t, f.give(f.as(f.owner), "owner@x.test", authz.EventJury, nil))
}

// A moderator made an observer loses rights: it is a removal in part and needs the delete key, like a shorter end.
func TestGrant_ModeratorToObserverNeedsTheDeleteKey(t *testing.T) {
	f := newFixture(t)
	mod := f.user("mod@x.test", "active", "user")
	require.NoError(t, f.give(f.as(f.owner), "mod@x.test", authz.EventModerator, nil))
	f.uc = f.withoutDeleteKey()
	requireErr(t, f.give(f.as(f.owner), "mod@x.test", authz.EventObserver, nil), accessGroupModel.ErrNotHeld)
	require.Equal(t, 1, f.scalar(`SELECT count(*) FROM event_managers WHERE event_id = $1 AND user_id = $2 AND role = 1`, f.event.ID, mod))
	// Without a moderator role to lose, an observer is given with the update key alone.
	f.user("obs@x.test", "active", "user")
	require.NoError(t, f.give(f.as(f.owner), "obs@x.test", authz.EventObserver, nil))
	// With the delete key it goes through.
	f.uc = f.fullUC()
	require.NoError(t, f.give(f.as(f.owner), "mod@x.test", authz.EventObserver, nil))
	require.Equal(t, 1, f.scalar(`SELECT count(*) FROM event_managers WHERE event_id = $1 AND user_id = $2 AND role = 2`, f.event.ID, mod))
}

// Only a jury that can decide counts: an active account, a group that is not archived and has an active member. An empty
// group or a blocked person leaves nobody to decide, so the organisers keep deciding.
func TestJury_OnlyAJuryThatCanDecideCounts(t *testing.T) {
	f := newFixture(t)
	jury := func() bool {
		j, _, err := f.uc.VerdictHolder(f.as(f.owner), f.event.ID)
		require.NoError(t, err)
		return j
	}
	require.False(t, jury())
	blocked := f.user("blocked@x.test", "blocked", "user")
	f.grantRow(f.event.ID, blocked, "event_jury", nil)
	require.False(t, jury(), "a blocked person decides nothing")
	f.exec(`UPDATE users SET status = 'active' WHERE id = $1`, blocked)
	require.True(t, jury())
	f.exec(`DELETE FROM event_access_grants WHERE role_key = 'event_jury'`)

	empty := f.group("empty")
	f.groupGrant(empty, f.event.ID, "event_jury")
	require.False(t, jury(), "an empty group decides nothing")
	gone := f.user("gone@x.test", "blocked", "user")
	f.exec(`INSERT INTO access_group_members (group_id, user_id) VALUES ($1, $2)`, empty, gone)
	require.False(t, jury(), "a group of blocked people decides nothing")
	active := f.user("active@x.test", "active", "user")
	f.exec(`INSERT INTO access_group_members (group_id, user_id) VALUES ($1, $2)`, empty, active)
	require.True(t, jury())
	f.exec(`UPDATE access_groups SET archived_at = now() WHERE id = $1`, empty)
	require.False(t, jury(), "an archived group decides nothing")
}
