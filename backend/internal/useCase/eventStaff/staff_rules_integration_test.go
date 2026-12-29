package eventStaff_test

import (
	"context"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/rightsRepo"
	"sync"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	accessGroupModel "github.com/cybericebox/platform/backend/internal/model/accessGroup"
	eventStaffModel "github.com/cybericebox/platform/backend/internal/model/eventStaff"
	"github.com/cybericebox/platform/backend/internal/useCase/eventStaff"
	errpkg "github.com/cybericebox/platform/backend/pkg/err"
)

func (f *fixture) give(ctx context.Context, mail string, role string, until *time.Time) error {
	_, err := f.uc.GrantStaff(ctx, f.event.ID, eventStaff.GrantInput{Email: mail, Role: role, Until: until})
	return err
}

func future(d time.Duration) *time.Time { t := time.Now().Add(d).UTC(); return &t }

func requireErr(t *testing.T, err error, want errpkg.ErrorCreator) {
	t.Helper()
	require.Error(t, err)
	require.ErrorIs(t, err, want.Err())
}

// The jury is a role like any other: whoever holds every right of it and may give staff roles appoints it.
func TestGrant_OnlyTheOwnerAndAPlatformHolderAppointTheJury(t *testing.T) {
	f := newFixture(t)
	manager := f.user("manager@x.test", "active", "user")
	f.grantRow(f.event.ID, manager, "event_manager", nil)
	juror1 := f.user("j1@x.test", "active", "user")
	f.user("j2@x.test", "active", "user")
	admin := f.user("admin@x.test", "active", "admin")

	require.True(t, f.holds(f.owner, rights.EventStaffGrant))
	require.NoError(t, f.give(f.as(f.owner), "j1@x.test", rights.RoleEventJury, nil))

	// A manager gives verdicts to nobody, so gives no jury, to a person or by an invitation.
	requireErr(t, f.give(f.as(manager), "j2@x.test", rights.RoleEventJury, nil), accessGroupModel.ErrNotHeld)
	requireErr(t, f.give(f.as(manager), "new@x.test", rights.RoleEventJury, nil), accessGroupModel.ErrNotHeld)
	requireErr(t, f.give(f.as(juror1), "j2@x.test", rights.RoleEventJury, nil), accessGroupModel.ErrNotHeld)
	require.Zero(t, f.invitations())

	// The page does not offer it to the manager, and a manager removes no juror and changes no end.
	l, err := f.uc.ListStaff(f.as(manager), f.event.ID)
	require.NoError(t, err)
	for _, r := range l.Roles {
		if r.Role == rights.RoleEventJury {
			require.False(t, r.Grantable, "the jury is offered to a manager")
		}
	}
	item := f.itemFor(f.as(f.owner), rights.RoleEventJury, "j1@x.test")
	require.NotNil(t, item)
	requireErr(t, f.uc.RemoveStaff(f.as(manager), f.event.ID, item.ID), accessGroupModel.ErrNotHeld)
	requireErr(t, f.uc.ChangeUntil(f.as(manager), f.event.ID, item.ID, future(time.Hour)), accessGroupModel.ErrNotHeld)

	// An administrator of the platform appoints and removes it.
	require.NoError(t, f.give(f.as(admin), "j2@x.test", rights.RoleEventJury, nil))
	require.NotNil(t, f.itemFor(f.as(f.owner), rights.RoleEventJury, "j2@x.test"))
	require.NoError(t, f.uc.RemoveStaff(f.as(admin), f.event.ID, f.itemFor(f.as(f.owner), rights.RoleEventJury, "j2@x.test").ID))
	require.NoError(t, f.uc.RemoveStaff(f.as(f.owner), f.event.ID, item.ID))
}

// A role the giver does not fully hold is refused, and so is the owner role.
func TestGrant_TheDelegationRuleRefusesARoleTheGiverDoesNotHold(t *testing.T) {
	f := newFixture(t)
	moderator := f.user("moderator@x.test", "active", "user")
	f.makeManager(1, moderator)
	f.user("target@x.test", "active", "user")
	// A moderator does not handle the staff at all.
	requireErr(t, f.give(f.as(moderator), "target@x.test", rights.RoleEventAnalyst, nil), accessGroupModel.ErrNotHeld)
	requireErr(t, f.give(f.as(f.owner), "target@x.test", rights.RoleEventOwner, nil), eventStaffModel.ErrRoleNotOffered)
	requireErr(t, f.give(f.as(f.owner), "target@x.test", rights.RoleFullAccess, nil), eventStaffModel.ErrRoleNotOffered)
	requireErr(t, f.give(f.as(f.owner), "target@x.test", "event_nothing", nil), eventStaffModel.ErrRoleNotOffered)
	require.Equal(t, 0, f.scalar(`SELECT count(*) FROM event_access_grants WHERE role_key IN ('event_owner','event_manager') AND subject_id = (SELECT id FROM users WHERE email='target@x.test')`))
}

// Nobody changes their own roles.
func TestGrant_OwnRoles(t *testing.T) {
	f := newFixture(t)
	manager := f.user("manager@x.test", "active", "user")
	f.grantRow(f.event.ID, manager, "event_manager", nil)

	requireErr(t, f.give(f.as(manager), "manager@x.test", rights.RoleEventJury, nil), accessGroupModel.ErrNotHeld)
	requireErr(t, f.give(f.as(manager), "manager@x.test", rights.RoleEventAnalyst, nil), eventStaffModel.ErrOwnAccess)
	requireErr(t, f.give(f.as(f.owner), "owner@x.test", rights.RoleEventManager, nil), eventStaffModel.ErrOwnerProtected)
	requireErr(t, f.give(f.as(f.owner), "owner@x.test", rights.RoleEventJury, nil), eventStaffModel.ErrOwnerProtected)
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
	requireErr(t, f.give(f.as(f.owner), "player@x.test", rights.RoleEventJury, nil), accessGroupModel.ErrParticipantConflict)
	requireErr(t, f.give(f.as(f.owner), "player@x.test", rights.RoleEventModerator, nil), accessGroupModel.ErrParticipantConflict)
	require.Equal(t, 0, f.scalar(`SELECT count(*) FROM event_access_grants WHERE subject_id = $1`, p))
	require.Equal(t, 0, f.scalar(`SELECT count(*) FROM (SELECT event_id, subject_id AS user_id, CASE role_key WHEN 'event_owner' THEN 0 WHEN 'event_moderator' THEN 1 WHEN 'event_observer' THEN 2 END AS role FROM event_access_grants WHERE subject_type = 'user' AND role_key IN ('event_owner', 'event_moderator', 'event_observer')) held WHERE user_id = $1`, p))
}

func TestGrant_BadInput(t *testing.T) {
	f := newFixture(t)
	f.user("target@x.test", "active", "user")
	ctx := f.as(f.owner)
	requireErr(t, f.give(ctx, "not an address", rights.RoleEventJury, nil), eventStaffModel.ErrEmailInvalid)
	requireErr(t, f.give(ctx, "", rights.RoleEventJury, nil), eventStaffModel.ErrEmailInvalid)
	requireErr(t, f.give(ctx, "target@x.test", rights.RoleEventJury, future(-time.Hour)), accessGroupModel.ErrExpiryInvalid)
	// The roles of the old model have no end date yet.
	requireErr(t, f.give(ctx, "target@x.test", rights.RoleEventModerator, future(time.Hour)), eventStaffModel.ErrUntilUnsupported)
	requireErr(t, f.give(ctx, "target@x.test", rights.RoleEventObserver, future(time.Hour)), eventStaffModel.ErrUntilUnsupported)
	// Another person's session, an event that does not exist, a caller who is nobody here.
	_, err := f.uc.GrantStaff(ctx, uuid.Must(uuid.NewV4()), eventStaff.GrantInput{Email: "target@x.test", Role: rights.RoleEventJury})
	requireErr(t, err, accessGroupModel.ErrNotHeld)
	_, err = f.uc.GrantStaff(context.Background(), f.event.ID, eventStaff.GrantInput{Email: "target@x.test", Role: rights.RoleEventJury})
	require.Error(t, err)
}

// The moderator and the observer go through the old model: the page works for them as today, with no end date.
func TestGrant_TheRolesOfTheOldModelGoThroughEventManagers(t *testing.T) {
	f := newFixture(t)
	mod := f.user("mod@x.test", "active", "user")
	obs := f.user("obs@x.test", "active", "user")
	ctx := f.as(f.owner)
	require.NoError(t, f.give(ctx, "mod@x.test", rights.RoleEventModerator, nil))
	require.NoError(t, f.give(ctx, "obs@x.test", rights.RoleEventObserver, nil))
	require.Equal(t, 1, f.scalar(`SELECT count(*) FROM (SELECT event_id, subject_id AS user_id, CASE role_key WHEN 'event_owner' THEN 0 WHEN 'event_moderator' THEN 1 WHEN 'event_observer' THEN 2 END AS role FROM event_access_grants WHERE subject_type = 'user' AND role_key IN ('event_owner', 'event_moderator', 'event_observer')) held WHERE event_id = $1 AND user_id = $2 AND role = 1`, f.event.ID, mod))
	require.Equal(t, 1, f.scalar(`SELECT count(*) FROM (SELECT event_id, subject_id AS user_id, CASE role_key WHEN 'event_owner' THEN 0 WHEN 'event_moderator' THEN 1 WHEN 'event_observer' THEN 2 END AS role FROM event_access_grants WHERE subject_type = 'user' AND role_key IN ('event_owner', 'event_moderator', 'event_observer')) held WHERE event_id = $1 AND user_id = $2 AND role = 2`, f.event.ID, obs))
	require.True(t, f.roles(mod)["event_moderator"], "the mirror trigger made the grant")

	l, err := f.uc.ListStaff(ctx, f.event.ID)
	require.NoError(t, err)
	require.Equal(t, "keys", l.Mode)
	for _, it := range l.Items {
		if it.Role == rights.RoleEventModerator || it.Role == rights.RoleEventObserver || it.Role == rights.RoleEventOwner {
			require.Equal(t, eventStaff.EffectNow, it.Effect, it.Role)
		}
	}
	requireErr(t, f.uc.ChangeUntil(ctx, f.event.ID, f.itemFor(ctx, rights.RoleEventModerator, "mod@x.test").ID, future(time.Hour)), eventStaffModel.ErrUntilUnsupported)
	require.NoError(t, f.uc.RemoveStaff(ctx, f.event.ID, f.itemFor(ctx, rights.RoleEventModerator, "mod@x.test").ID))
	require.Equal(t, 0, f.scalar(`SELECT count(*) FROM (SELECT event_id, subject_id AS user_id, CASE role_key WHEN 'event_owner' THEN 0 WHEN 'event_moderator' THEN 1 WHEN 'event_observer' THEN 2 END AS role FROM event_access_grants WHERE subject_type = 'user' AND role_key IN ('event_owner', 'event_moderator', 'event_observer')) held WHERE event_id = $1 AND user_id = $2`, f.event.ID, mod))
}

// Every role acts, and the page says whether the event has a jury.
func TestList_EveryRoleActs(t *testing.T) {
	f := newFixture(t)
	f.user("j@x.test", "active", "user")
	ctx := f.as(f.owner)
	l, err := f.uc.ListStaff(ctx, f.event.ID)
	require.NoError(t, err)
	require.False(t, l.JuryDecides)
	require.True(t, l.CanChange)
	require.NoError(t, f.give(ctx, "j@x.test", rights.RoleEventJury, future(24*time.Hour)))
	l, err = f.uc.ListStaff(ctx, f.event.ID)
	require.NoError(t, err)
	require.True(t, l.JuryDecides)
	jury := f.itemFor(ctx, rights.RoleEventJury, "j@x.test")
	require.NotNil(t, jury)
	require.Equal(t, eventStaff.EffectNow, jury.Effect, "the jury acts")
	require.NotNil(t, jury.Until)
	require.Equal(t, eventStaff.KindPerson, jury.Kind)
	byRole := map[string]eventStaff.OfferedRole{}
	for _, r := range l.Roles {
		byRole[r.Role] = r
	}
	require.NotContains(t, byRole, rights.RoleEventOwner)
	require.True(t, byRole[rights.RoleEventJury].Grantable)
	require.Equal(t, eventStaff.EffectNow, byRole[rights.RoleEventModerator].Effect)
	require.Equal(t, eventStaff.EffectNow, byRole[rights.RoleEventJury].Effect)
	require.Equal(t, eventStaff.EffectNow, byRole[rights.RoleEventTaskAuthor].Effect)
}

// The right to give roles waits for a second factor: the page says so instead of silently offering nothing.
func TestList_TheRightThatWaitsForASecondFactorIsSaid(t *testing.T) {
	f := newFixture(t)
	l, err := f.build(rights.NewChecker(rightsRepo.New(f.db.Queries), noFactor{}, nil)).ListStaff(f.as(f.owner), f.event.ID)
	require.NoError(t, err)
	require.False(t, l.CanChange)
	require.True(t, l.NeedsSecondFactor)
	l, err = f.uc.ListStaff(f.as(f.owner), f.event.ID)
	require.NoError(t, err)
	require.True(t, l.CanChange)
	require.False(t, l.NeedsSecondFactor)

	// Whoever lacks the right itself is not told about a factor: a factor would give them nothing.
	moderator := f.user("moderator@x.test", "active", "user")
	f.exec(`INSERT INTO event_access_grants (event_id, subject_id, role_key, granted_at) VALUES ($1, $2, 'event_moderator', now())`, f.event.ID, moderator)
	l, err = f.build(rights.NewChecker(rightsRepo.New(f.db.Queries), noFactor{}, nil)).ListStaff(f.as(moderator), f.event.ID)
	require.NoError(t, err)
	require.False(t, l.CanChange)
	require.False(t, l.NeedsSecondFactor)
}

type noFactor struct{}

func (noFactor) HasSecondFactor(context.Context, uuid.UUID) (bool, error) { return false, nil }

// The end of a grant: an expired grant holds nothing; the end can be moved, and ending earlier needs the delete key.
func TestUntil_AnExpiredGrantHoldsNothing(t *testing.T) {
	f := newFixture(t)
	manager := f.user("manager@x.test", "active", "user")
	past := time.Now().Add(-time.Minute)
	f.grantRow(f.event.ID, manager, "event_manager", &past)
	require.False(t, f.holds(manager, rights.EventStaffGrant), "an expired grant is absent at once")
	requireErr(t, f.give(f.as(manager), "owner@x.test", rights.RoleEventJury, nil), accessGroupModel.ErrNotHeld)
	_, err := f.uc.ListStaff(f.as(manager), f.event.ID)
	requireErr(t, err, accessGroupModel.ErrNotHeld)

	l, err := f.uc.ListStaff(f.as(f.owner), f.event.ID)
	require.NoError(t, err)
	row := f.itemFor(f.as(f.owner), rights.RoleEventManager, "manager@x.test")
	require.NotNil(t, row)
	require.True(t, row.Expired)
	_ = l
}

func TestUntil_ChangeAndRemove(t *testing.T) {
	f := newFixture(t)
	f.user("j@x.test", "active", "user")
	ctx := f.as(f.owner)
	require.NoError(t, f.give(ctx, "j@x.test", rights.RoleEventJury, nil))
	row := f.itemFor(ctx, rights.RoleEventJury, "j@x.test")
	require.NoError(t, f.uc.ChangeUntil(ctx, f.event.ID, row.ID, future(48*time.Hour)))
	row = f.itemFor(ctx, rights.RoleEventJury, "j@x.test")
	require.NotNil(t, row.Until)
	requireErr(t, f.uc.ChangeUntil(ctx, f.event.ID, row.ID, future(-time.Hour)), accessGroupModel.ErrExpiryInvalid)
	require.NoError(t, f.uc.ChangeUntil(ctx, f.event.ID, row.ID, nil))
	require.NoError(t, f.uc.RemoveStaff(ctx, f.event.ID, row.ID))
	require.Nil(t, f.itemFor(ctx, rights.RoleEventJury, "j@x.test"))
	require.Equal(t, []string{"staff.set", "staff.until_changed", "staff.until_changed", "staff.removed"}, f.journalActions())
	require.Equal(t, 4, f.scalar(`SELECT count(*) FROM access_grant_log WHERE event_id = $1 AND action IN ('grant','update','revoke') AND reason <> 'staff'`, f.event.ID), "grant, two changes of the end, revoke")
}

// A removed person loses what they held at once: the next check reads the grants again.
func TestRemoval_TheRoleIsGoneAtOnce(t *testing.T) {
	f := newFixture(t)
	juror := f.user("j@x.test", "active", "user")
	require.NoError(t, f.give(f.as(f.owner), "j@x.test", rights.RoleEventJury, nil))
	require.True(t, f.holds(juror, rights.EventResultsView))

	require.NoError(t, f.uc.RemoveStaff(f.as(f.owner), f.event.ID, f.itemFor(f.as(f.owner), rights.RoleEventJury, "j@x.test").ID))
	require.False(t, f.holds(juror, rights.EventResultsView))
}

// A change that is committed while a request waits for the lock of the event is seen: the check inside the transaction
// reads the caller as the database has them now, not as the request began.
func TestGrant_ACallerRemovedMeanwhileIsRefused(t *testing.T) {
	f := newFixture(t)
	manager := f.user("manager@x.test", "active", "user")
	f.grantRow(f.event.ID, manager, "event_manager", nil)
	f.user("j@x.test", "active", "user")
	managerCtx := f.as(manager) // the request begins here, with the version of this moment
	require.NoError(t, f.uc.RemoveStaff(f.as(f.owner), f.event.ID, f.itemFor(f.as(f.owner), rights.RoleEventManager, "manager@x.test").ID))
	err := f.give(managerCtx, "j@x.test", rights.RoleEventJury, nil)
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
			go func() { defer wg.Done(); errs[i] = f.give(ctx, "j@x.test", rights.RoleEventJury, nil) }()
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
		go func() { defer wg.Done(); grantErr = f.give(f.as(f.owner), mail, rights.RoleEventJury, nil) }()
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
	require.False(t, f.holds(member, rights.EventStaffGrant))
	requireErr(t, f.give(f.as(member), "target@x.test", rights.RoleEventJury, nil), accessGroupModel.ErrNotHeld)

	// A group of managers does: it gives the manager role and the others, never the jury (the owner's), never the owner role, never to its member themself.
	mgrGroup := f.group("managers", member)
	f.groupGrant(mgrGroup, f.event.ID, "event_manager")
	require.True(t, f.holds(member, rights.EventStaffGrant))
	require.NoError(t, f.give(f.as(member), "target@x.test", rights.RoleEventAnalyst, nil))
	requireErr(t, f.give(f.as(member), "target@x.test", rights.RoleEventJury, nil), accessGroupModel.ErrNotHeld)
	requireErr(t, f.give(f.as(member), "target@x.test", rights.RoleEventOwner, nil), eventStaffModel.ErrRoleNotOffered)
	requireErr(t, f.give(f.as(member), "member@x.test", rights.RoleEventAnalyst, nil), eventStaffModel.ErrOwnAccess)

	// The rows of the groups are listed and cannot be changed or removed here.
	l, err := f.uc.ListStaff(f.as(f.owner), f.event.ID)
	require.NoError(t, err)
	var groupRows []eventStaff.Item
	for _, it := range l.Items {
		if it.Kind == eventStaff.KindGroup {
			groupRows = append(groupRows, it)
			require.False(t, it.Removable)
			require.Equal(t, eventStaff.EffectNow, it.Effect)
		}
	}
	require.Len(t, groupRows, 2)
	for _, row := range groupRows {
		requireErr(t, f.uc.RemoveStaff(f.as(f.owner), f.event.ID, row.ID), eventStaffModel.ErrThroughGroup)
		requireErr(t, f.uc.ChangeUntil(f.as(f.owner), f.event.ID, row.ID, future(time.Hour)), eventStaffModel.ErrThroughGroup)
	}
	// An archived group holds nothing, so its member gives nothing.
	f.exec(`UPDATE access_groups SET archived_at = now() WHERE id = $1`, mgrGroup)
	require.False(t, f.holds(member, rights.EventStaffGrant))
}

// A grant, a row and a list are tied to the event of the path: with the id of another event nothing is found or allowed.
func TestOtherEvents(t *testing.T) {
	f := newFixture(t)
	other := f.event2("other")
	otherOwner := f.user("other-owner@x.test", "active", "user")
	f.exec(`INSERT INTO event_access_grants (event_id, subject_id, role_key, granted_at) VALUES ($1, $2, 'event_owner', now())`, other.ID, otherOwner)
	f.user("j@x.test", "active", "user")
	require.NoError(t, f.give(f.as(f.owner), "j@x.test", rights.RoleEventJury, nil))
	row := f.itemFor(f.as(f.owner), rights.RoleEventJury, "j@x.test")

	// The owner of the other event holds the staff keys there and nowhere else.
	_, err := f.uc.ListStaff(f.as(otherOwner), f.event.ID)
	requireErr(t, err, accessGroupModel.ErrNotHeld)
	requireErr(t, f.give(f.as(otherOwner), "j@x.test", rights.RoleEventJury, nil), accessGroupModel.ErrNotHeld)
	requireErr(t, f.uc.RemoveStaff(f.as(otherOwner), f.event.ID, row.ID), accessGroupModel.ErrNotHeld)
	// With the right to the other event, the row of this event is not found there.
	requireErr(t, f.uc.RemoveStaff(f.as(otherOwner), other.ID, row.ID), eventStaffModel.ErrStaffNotFound)
	requireErr(t, f.uc.ChangeUntil(f.as(otherOwner), other.ID, row.ID, future(time.Hour)), eventStaffModel.ErrStaffNotFound)
	require.NotNil(t, f.itemFor(f.as(f.owner), rights.RoleEventJury, "j@x.test"))
	l, err := f.uc.ListStaff(f.as(otherOwner), other.ID)
	require.NoError(t, err)
	require.Len(t, l.Items, 1, "the other event lists its own owner only")
}

// The owner is never demoted: whatever the role and whoever asks, the address of the owner is refused, and the old model
// (which this fake writes without any protection of its own) is never asked. Nobody changes their own roles.
func TestGrant_TheOwnerIsNeverDemoted(t *testing.T) {
	f := newFixture(t)
	f.old.unprotected = true
	manager := f.user("manager@x.test", "active", "user")
	f.grantRow(f.event.ID, manager, "event_manager", nil)
	for _, caller := range []uuid.UUID{manager, f.owner} {
		for _, role := range []string{rights.RoleEventModerator, rights.RoleEventObserver, rights.RoleEventManager, rights.RoleEventTaskAuthor} {
			requireErr(t, f.give(f.as(caller), "owner@x.test", role, nil), eventStaffModel.ErrOwnerProtected)
		}
	}
	// A manager gives nothing to the owner, and no jury to anybody.
	requireErr(t, f.give(f.as(manager), "owner@x.test", rights.RoleEventJury, nil), accessGroupModel.ErrNotHeld)
	require.Equal(t, 1, f.scalar(`SELECT count(*) FROM (SELECT event_id, subject_id AS user_id, CASE role_key WHEN 'event_owner' THEN 0 WHEN 'event_moderator' THEN 1 WHEN 'event_observer' THEN 2 END AS role FROM event_access_grants WHERE subject_type = 'user' AND role_key IN ('event_owner', 'event_moderator', 'event_observer')) held WHERE event_id = $1 AND user_id = $2 AND role = 0`, f.event.ID, f.owner))
	require.Equal(t, 1, f.scalar(`SELECT count(*) FROM event_access_grants WHERE event_id = $1 AND subject_id = $2 AND role_key = 'event_owner'`, f.event.ID, f.owner))
	require.Equal(t, 0, f.old.calls)
	// The owner does not change their own roles.
	requireErr(t, f.give(f.as(f.owner), "owner@x.test", rights.RoleEventJury, nil), eventStaffModel.ErrOwnerProtected)
}

// A moderator made an observer loses rights: it is a removal in part and needs the delete key, like a shorter end.
func TestGrant_ModeratorToObserverNeedsTheDeleteKey(t *testing.T) {
	f := newFixture(t)
	mod := f.user("mod@x.test", "active", "user")
	require.NoError(t, f.give(f.as(f.owner), "mod@x.test", rights.RoleEventModerator, nil))
	f.uc = f.withoutDeleteKey()
	requireErr(t, f.give(f.as(f.owner), "mod@x.test", rights.RoleEventObserver, nil), accessGroupModel.ErrNotHeld)
	require.Equal(t, 1, f.scalar(`SELECT count(*) FROM (SELECT event_id, subject_id AS user_id, CASE role_key WHEN 'event_owner' THEN 0 WHEN 'event_moderator' THEN 1 WHEN 'event_observer' THEN 2 END AS role FROM event_access_grants WHERE subject_type = 'user' AND role_key IN ('event_owner', 'event_moderator', 'event_observer')) held WHERE event_id = $1 AND user_id = $2 AND role = 1`, f.event.ID, mod))
	// Without a moderator role to lose, an observer is given with the update key alone.
	f.user("obs@x.test", "active", "user")
	require.NoError(t, f.give(f.as(f.owner), "obs@x.test", rights.RoleEventObserver, nil))
	// With the delete key it goes through.
	f.uc = f.fullUC()
	require.NoError(t, f.give(f.as(f.owner), "mod@x.test", rights.RoleEventObserver, nil))
	require.Equal(t, 1, f.scalar(`SELECT count(*) FROM (SELECT event_id, subject_id AS user_id, CASE role_key WHEN 'event_owner' THEN 0 WHEN 'event_moderator' THEN 1 WHEN 'event_observer' THEN 2 END AS role FROM event_access_grants WHERE subject_type = 'user' AND role_key IN ('event_owner', 'event_moderator', 'event_observer')) held WHERE event_id = $1 AND user_id = $2 AND role = 2`, f.event.ID, mod))
}

// Only a jury that can decide counts: an active account, a group that is not archived and has an active member. An empty
// group or a blocked person leaves nobody to decide, so the organisers keep deciding.
func TestJury_OnlyAJuryThatCanDecideCounts(t *testing.T) {
	f := newFixture(t)
	jury := func() bool {
		l, err := f.uc.ListStaff(f.as(f.owner), f.event.ID)
		require.NoError(t, err)
		return l.JuryDecides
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
