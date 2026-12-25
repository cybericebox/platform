package postgres_test

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventManagerRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/rightsRepo"
	eventManagerModel "github.com/cybericebox/platform/backend/internal/model/eventManager"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
)

func agScalar(t *testing.T, db *testhelpers.TestDB, sql string, args ...any) int64 {
	t.Helper()
	var n int64
	if err := db.Pool.QueryRow(context.Background(), sql, args...).Scan(&n); err != nil {
		t.Fatalf("%s: %v", sql, err)
	}
	return n
}

func agExec(t *testing.T, db *testhelpers.TestDB, sql string, args ...any) {
	t.Helper()
	if _, err := db.Pool.Exec(context.Background(), sql, args...); err != nil {
		t.Fatalf("%s: %v", sql, err)
	}
}

// access_version moves with the grant rows themselves, whoever writes them.
func TestAccessGrants_GrantTablesBumpAccessVersion(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	event := mustSeedEventForParticipants(t, db, "access-bump")
	userID := mustSeedUser(t, db, "access-bump@test.test")
	version := func() int64 { return agScalar(t, db, `SELECT access_version FROM users WHERE id = $1`, userID) }

	v := version()
	agExec(t, db, `INSERT INTO access_grants (subject_id, role_key) VALUES ($1, 'catalog_reader')`, userID)
	if version() <= v {
		t.Fatal("a platform grant insert must bump access_version")
	}
	v = version()
	agExec(t, db, `UPDATE access_grants SET role_key = 'catalog_editor' WHERE subject_id = $1`, userID)
	if version() <= v {
		t.Fatal("a platform grant update must bump access_version")
	}
	v = version()
	agExec(t, db, `DELETE FROM access_grants WHERE subject_id = $1`, userID)
	if version() <= v {
		t.Fatal("a platform grant delete must bump access_version")
	}
	v = version()
	agExec(t, db, `INSERT INTO event_access_grants (event_id, subject_id, role_key) VALUES ($1, $2, 'event_observer')`, event.ID, userID)
	if version() <= v {
		t.Fatal("an event grant insert must bump access_version")
	}
	v = version()
	agExec(t, db, `UPDATE event_access_grants SET role_key = 'event_analyst' WHERE subject_id = $1`, userID)
	if version() <= v {
		t.Fatal("an event grant update must bump access_version")
	}
	v = version()
	agExec(t, db, `DELETE FROM event_access_grants WHERE subject_id = $1`, userID)
	if version() <= v {
		t.Fatal("an event grant delete must bump access_version")
	}
}

// The role of an account is one personal grant on everything; the plain user holds none.
func TestAccessGrants_TheRoleOfAnAccountIsAGrant(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	userID := mustSeedUser(t, db, "access-role@test.test")
	version := func() int64 { return agScalar(t, db, `SELECT access_version FROM users WHERE id = $1`, userID) }
	set := func(role string) {
		if err := db.Queries.SetUserPlatformRole(ctx, postgres.SetUserPlatformRoleParams{UserID: userID, Role: role}); err != nil {
			t.Fatal(err)
		}
	}
	held := func(role string) int64 {
		return agScalar(t, db, `SELECT count(*) FROM users WHERE id = $1 AND access_user_roles(id) = ARRAY [$2::text] AND access_user_role(id) = $2`, userID, role)
	}
	if held("user") != 1 {
		t.Fatal("a new account is a plain user")
	}
	v := version()
	set("admin")
	set("admin")
	set("support")
	if held("support") != 1 || version() <= v {
		t.Fatal("one role replaces the other and moves the version")
	}
	set("user")
	if held("user") != 1 {
		t.Fatal("no role is left")
	}
	// grant, revoke and grant, revoke: a repeat writes nothing.
	if n := agScalar(t, db, `SELECT count(*) FROM access_grant_log WHERE subject_id = $1`, userID); n != 4 {
		t.Fatalf("journal rows = %d, want 4", n)
	}
}

// The staff of an event is its grants: one of moderator and observer at a time, the owner is not touched, a grant that
// ran out is none, every change is in the journal, and the old table is no longer read or copied.
func TestAccessGrants_EventStaffIsTheGrants(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	event := mustSeedEventForParticipants(t, db, "access-staff")
	owner := mustSeedUser(t, db, "access-staff-owner@test.test")
	person := mustSeedUser(t, db, "access-staff@test.test")
	staff := eventManagerRepo.New(db.Queries)
	put := func(user uuid.UUID, role eventManagerModel.Role) (eventManagerModel.EventManager, error) {
		m, err := eventManagerModel.New(event.ID, user, role, time.Now().UTC())
		if err != nil {
			t.Fatal(err)
		}
		return staff.Upsert(ctx, m)
	}
	grants := func(user uuid.UUID) int64 {
		return agScalar(t, db, `SELECT count(*) FROM event_access_grants WHERE event_id = $1 AND subject_id = $2`, event.ID, user)
	}

	if err := db.Queries.SetEventHeadRow(ctx, postgres.SetEventHeadRowParams{EventID: event.ID, UserID: owner}); err != nil {
		t.Fatal(err)
	}
	if _, err := put(owner, eventManagerModel.RoleViewer); err == nil {
		t.Fatal("the owner is not made an observer")
	}
	if n, err := staff.DeleteNonOwner(ctx, event.ID, owner); err != nil || n != 0 || grants(owner) != 1 {
		t.Fatalf("the owner is not removed: %d %v", n, err)
	}
	if _, err := put(person, eventManagerModel.RoleManager); err != nil {
		t.Fatal(err)
	}
	if got, err := put(person, eventManagerModel.RoleViewer); err != nil || got.Role != eventManagerModel.RoleViewer || grants(person) != 1 {
		t.Fatalf("a new role replaces the old one: %v %v", got.Role, err)
	}
	list, err := staff.List(ctx, event.ID)
	if err != nil || len(list) != 2 || list[0].UserID != owner || list[1].Role != eventManagerModel.RoleViewer {
		t.Fatalf("list %+v %v", list, err)
	}
	agExec(t, db, `UPDATE event_access_grants SET expires_at = now() - interval '1 minute' WHERE subject_id = $1`, person)
	if _, err = staff.Get(ctx, event.ID, person); err == nil {
		t.Fatal("a grant that ran out is none")
	}
	if _, err = put(person, eventManagerModel.RoleViewer); err != nil {
		t.Fatal(err)
	}
	if _, err = staff.Get(ctx, event.ID, person); err != nil {
		t.Fatalf("given again it acts: %v", err)
	}
	if n, err := staff.DeleteNonOwner(ctx, event.ID, person); err != nil || n != 1 || grants(person) != 0 {
		t.Fatalf("removal: %d %v", n, err)
	}
	// manager, observer in its place (revoke and grant), removal.
	if n := agScalar(t, db, `SELECT count(*) FROM access_grant_log WHERE event_id = $1 AND subject_id = $2`, event.ID, person); n != 4 {
		t.Fatalf("journal rows = %d, want 4", n)
	}
	// Through the store and the checker: the observer reads, does not change.
	agExec(t, db, `UPDATE users SET status = 'active'`)
	if _, err = put(person, eventManagerModel.RoleViewer); err != nil {
		t.Fatal(err)
	}
	checker := rights.NewChecker(rightsRepo.New(db.Queries), rights.FactorsOff, nil)
	if ok, err := checker.Check(ctx, person, rights.EventOpen, rights.Event(event.ID)); err != nil || !ok {
		t.Fatalf("observer must read the event: %v %v", ok, err)
	}
	if ok, _ := checker.Check(ctx, person, rights.EventSettingsEdit, rights.Event(event.ID)); ok {
		t.Fatal("observer must not change the event")
	}
}
