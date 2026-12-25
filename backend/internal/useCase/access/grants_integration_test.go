package access_test

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	accessRoleModel "github.com/cybericebox/platform/backend/internal/model/accessRole"
	"github.com/cybericebox/platform/backend/internal/useCase/access"
)

// Giving a role again with an earlier end takes part of it away, so it needs the right to take it back.
func TestAnEarlierEndNeedsTheRightToTake(t *testing.T) {
	f := setup(t)
	event := f.event()
	on := access.Object{EventID: event}
	owner := f.user("owner@test.test")
	f.exec(`INSERT INTO event_access_grants (event_id, subject_id, role_key) VALUES ($1, $2, 'event_owner')`, event, owner)
	gate, err := f.uc.CreateAccessRole(as(owner), event, access.RoleInput{Name: "Gate", Rights: []rights.Right{rights.EventSee, rights.EventOpen, rights.EventParticipantsView}})
	require.NoError(t, err)
	giverRole, err := f.uc.CreateAccessRole(as(owner), event, access.RoleInput{Name: "Giver", Rights: []rights.Right{
		rights.EventSee, rights.EventOpen, rights.EventParticipantsView, rights.EventStaffView, rights.EventStaffGrant}})
	require.NoError(t, err)
	giver, person := f.user("giver@test.test"), f.user("person@test.test")
	_, err = f.uc.GrantAccessRole(as(owner), on, access.GrantInput{SubjectType: "user", SubjectID: giver, Role: giverRole.Key})
	require.NoError(t, err)

	base := time.Now().UTC().Truncate(time.Second).Add(72 * time.Hour)
	at := func(hours int) *time.Time { v := base.Add(time.Duration(hours) * time.Hour); return &v }
	give := func(by uuid.UUID, end *time.Time) error {
		_, err := f.uc.GrantAccessRole(as(by), on, access.GrantInput{SubjectType: "user", SubjectID: person, Role: gate.Key, ExpiresAt: end, Reason: "shift"})
		return err
	}
	stored := func() *time.Time {
		var end *time.Time
		require.NoError(t, f.db.Pool.QueryRow(context.Background(),
			`SELECT expires_at FROM event_access_grants WHERE subject_id = $1 AND role_key = $2`, person, gate.Key).Scan(&end))
		return end
	}

	require.NoError(t, give(giver, nil), "a new grant needs the right to give only")
	is(t, give(giver, at(0)), accessRoleModel.ErrNotAllowed.Err())
	require.Nil(t, stored(), "a refused change leaves the end as it was")
	require.NoError(t, give(giver, nil), "the same end")
	require.NoError(t, give(owner, at(48)), "the holder of the right to take shortens")
	is(t, give(giver, at(24)), accessRoleModel.ErrNotAllowed.Err())
	require.NoError(t, give(giver, at(48)), "the same end")
	require.NoError(t, give(giver, at(96)), "a later end")
	require.WithinDuration(t, *at(96), *stored(), 0)
	require.NoError(t, give(giver, nil), "no end at all is an extension")
	require.Nil(t, stored())

	var changes []string
	rows, err := f.db.Pool.Query(context.Background(),
		`SELECT reason FROM access_grant_log WHERE subject_id = $1 AND action = 'update' ORDER BY id`, person)
	require.NoError(t, err)
	for rows.Next() {
		var reason string
		require.NoError(t, rows.Scan(&reason))
		changes = append(changes, reason)
	}
	require.NoError(t, rows.Err())
	text := func(h int) string { return at(h).Format(time.RFC3339) }
	require.Equal(t, []string{
		"end: none -> " + text(48) + "; shift",
		"end: " + text(48) + " -> " + text(96) + "; shift",
		"end: " + text(96) + " -> none; shift",
	}, changes)

	// Neither the owner role nor a role written elsewhere gets an end this way.
	is(t, errOf(f.uc.GrantAccessRole(as(owner), on, access.GrantInput{SubjectType: "user", SubjectID: person, Role: rights.RoleEventOwner, ExpiresAt: at(0)})),
		accessRoleModel.ErrRoleNotForObject.Err())
	for _, role := range []string{rights.RoleEventModerator, rights.RoleEventObserver} {
		is(t, errOf(f.uc.GrantAccessRole(as(owner), on, access.GrantInput{SubjectType: "user", SubjectID: person, Role: role, ExpiresAt: at(0)})),
			accessRoleModel.ErrRoleSetElsewhere.Err())
	}
	root := f.holder("root@test.test", rights.RoleFullAccess)
	// The roles on everything are given here like any other, and the account shows them.
	for _, role := range []string{rights.RoleObserver, rights.RoleAdministrator} {
		require.NoError(t, errOf(f.uc.GrantAccessRole(as(root), access.Object{}, access.GrantInput{SubjectType: "user", SubjectID: person, Role: role, ExpiresAt: at(96)})), role)
	}
	var shown string
	require.NoError(t, f.db.Pool.QueryRow(context.Background(), `SELECT access_user_role($1)`, person).Scan(&shown))
	require.Equal(t, rights.RoleAdministrator, shown)
}

func errOf(_ uuid.UUID, err error) error { return err }

// A member who is becoming a participant at the same time is seen by the grant to their group.
func TestAGroupGrantWaitsForAMemberWhoIsBeingApproved(t *testing.T) {
	f := setup(t)
	ctx := context.Background()
	event := f.event()
	owner, member := f.user("owner@test.test"), f.user("member@test.test")
	f.exec(`INSERT INTO event_access_grants (event_id, subject_id, role_key) VALUES ($1, $2, 'event_owner')`, event, owner)
	// Giving a role to a group is for who handles groups.
	f.exec(`INSERT INTO access_grants (subject_id, role_key) VALUES ($1, 'admin')`, owner)
	group := uuid.Must(uuid.NewV7())
	f.exec(`INSERT INTO access_groups (id, name) VALUES ($1, 'Jury')`, group)
	f.exec(`INSERT INTO access_group_members (group_id, user_id) VALUES ($1, $2)`, group, member)

	// The approval holds the lock of the person at the event, as the participant flow does.
	approval, err := f.db.Pool.Begin(ctx)
	require.NoError(t, err)
	defer func() { _ = approval.Rollback(ctx) }()
	_, err = approval.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text || ':' || $2::uuid::text, 0))`, event, member)
	require.NoError(t, err)
	_, err = approval.Exec(ctx, `INSERT INTO event_participants (event_id, user_id, status, created_at) VALUES ($1, $2, 2, now())`, event, member)
	require.NoError(t, err)

	done := make(chan error, 1)
	go func() {
		done <- errOf(f.uc.GrantAccessRole(as(owner), access.Object{EventID: event},
			access.GrantInput{SubjectType: "group", SubjectID: group, Role: rights.RoleEventJury}))
	}()
	require.Eventually(t, func() bool {
		var waiting bool
		scanErr := f.db.Pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND NOT granted)`).Scan(&waiting)
		return scanErr == nil && waiting
	}, 10*time.Second, 20*time.Millisecond, "the grant waits for the approval")
	require.NoError(t, approval.Commit(ctx))
	is(t, <-done, accessRoleModel.ErrParticipantConflict.Err())
}
