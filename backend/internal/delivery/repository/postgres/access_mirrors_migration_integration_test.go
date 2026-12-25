package postgres_test

import (
	"context"
	"os"
	"strings"
	"testing"

	"github.com/cybericebox/platform/backend/internal/testhelpers"
)

// Migration 0311 adds to the grants what only the old column and table hold, refuses a difference it cannot read, and
// goes back with the old places filled again.
func TestMigration0311ReconcilesTheOldRoles(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	exec := func(name string) error {
		t.Helper()
		body, err := os.ReadFile("migrations/" + name + ".sql")
		if err != nil {
			t.Fatal(err)
		}
		_, err = db.Pool.Exec(ctx, string(body))
		return err
	}
	run := func(direction string) error { return exec("0311_access_mirrors_removed." + direction) }
	// 0327 dropped the old places: its way down brings them back first.
	if err := exec("0313_access_old_columns_removed.down"); err != nil {
		t.Fatalf("0327 down: %v", err)
	}
	if err := run("down"); err != nil {
		t.Fatalf("down: %v", err)
	}
	event := mustSeedEventForParticipants(t, db, "mirrors").ID
	admin := mustSeedUser(t, db, "mirrors-admin@test.test")
	owner := mustSeedUser(t, db, "mirrors-owner@test.test")
	second := mustSeedUser(t, db, "mirrors-second@test.test")
	observer := mustSeedUser(t, db, "mirrors-observer@test.test")
	agExec(t, db, `UPDATE users SET role = 'admin' WHERE id = $1`, admin)
	for i, row := range []struct {
		user any
		role int
	}{{owner, 0}, {second, 0}, {observer, 2}} {
		agExec(t, db, `INSERT INTO event_managers (event_id, user_id, role, created_at) VALUES ($1, $2, $3, now() + make_interval(secs => $4))`, event, row.user, row.role, i)
	}
	// The grants are lost: only the old places know.
	agExec(t, db, `DELETE FROM access_grants`)
	agExec(t, db, `DELETE FROM event_access_grants`)

	// A difference that reads two ways stops the migration and changes nothing.
	agExec(t, db, `INSERT INTO access_grants (subject_id, role_key) VALUES ($1, 'admin_viewer')`, observer)
	if err := run("up"); err == nil || !strings.Contains(err.Error(), "differ from users.role") {
		t.Fatalf("a differing account role: %v", err)
	}
	agExec(t, db, `DELETE FROM access_grants`)
	agExec(t, db, `INSERT INTO event_access_grants (event_id, subject_id, role_key) VALUES ($1, $2, 'event_moderator')`, event, observer)
	if err := run("up"); err == nil || !strings.Contains(err.Error(), "differ from event_managers") {
		t.Fatalf("a differing staff role: %v", err)
	}
	if n := agScalar(t, db, `SELECT count(*) FROM event_access_grants`); n != 1 {
		t.Fatalf("a refused migration changed the grants: %d", n)
	}
	agExec(t, db, `DELETE FROM event_access_grants`)

	if err := run("up"); err != nil {
		t.Fatalf("up: %v", err)
	}
	for want, user := range map[string]any{"event_owner": owner, "event_moderator": second, "event_observer": observer} {
		if n := agScalar(t, db, `SELECT count(*) FROM event_access_grants WHERE event_id = $1 AND subject_id = $2 AND role_key = $3`, event, user, want); n != 1 {
			t.Errorf("%s was not added", want)
		}
	}
	if n := agScalar(t, db, `SELECT count(*) FROM access_grants WHERE subject_id = $1 AND role_key = 'admin'`, admin); n != 1 {
		t.Error("the account role was not added")
	}
	// Nothing copies the old places any more.
	agExec(t, db, `UPDATE users SET role = 'super_admin' WHERE id = $1`, second)
	agExec(t, db, `DELETE FROM event_managers`)
	if n := agScalar(t, db, `SELECT count(*) FROM access_grants WHERE subject_id = $1`, second); n != 0 {
		t.Error("the column is still copied")
	}
	if n := agScalar(t, db, `SELECT count(*) FROM event_access_grants WHERE event_id = $1`, event); n != 3 {
		t.Errorf("the old table is still copied: %d grants", n)
	}

	// Down fills the old places from the grants.
	if err := run("down"); err != nil {
		t.Fatalf("down: %v", err)
	}
	if n := agScalar(t, db, `SELECT count(*) FROM event_managers WHERE event_id = $1`, event); n != 3 {
		t.Errorf("event_managers after down: %d rows", n)
	}
	if n := agScalar(t, db, `SELECT count(*) FROM users WHERE id = $1 AND role = 'user'`, second); n != 1 {
		t.Error("the column after down does not follow the grants")
	}

	// 0327 goes up over what 0311 left and comes down with the old places filled from the grants.
	if err := run("up"); err != nil {
		t.Fatalf("up again: %v", err)
	}
	agExec(t, db, `INSERT INTO access_grants (subject_id, role_key) VALUES ($1, 'super_admin')`, second)
	if err := exec("0313_access_old_columns_removed.up"); err != nil {
		t.Fatalf("0327 up: %v", err)
	}
	if n := agScalar(t, db, `SELECT count(*) FROM information_schema.columns WHERE table_name = 'users' AND column_name = 'role'`) +
		agScalar(t, db, `SELECT count(*) FROM information_schema.tables WHERE table_name = 'event_managers'`); n != 0 {
		t.Errorf("0327 left the old places: %d", n)
	}
	if n := agScalar(t, db, `SELECT count(*) FROM pg_proc WHERE prosrc ~* 'event_managers|users\.role'`); n != 0 {
		t.Errorf("a function of the database still names the old places: %d", n)
	}
	if err := exec("0313_access_old_columns_removed.down"); err != nil {
		t.Fatalf("0327 down again: %v", err)
	}
	if n := agScalar(t, db, `SELECT count(*) FROM users WHERE id = $1 AND role = 'super_admin'`, second); n != 1 {
		t.Error("0327 down did not take the role from the grants")
	}
	if n := agScalar(t, db, `SELECT count(*) FROM event_managers WHERE event_id = $1`, event); n != 3 {
		t.Errorf("event_managers after 0327 down: %d rows", n)
	}
}
