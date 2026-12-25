package testhelpers

import (
	"context"
	"testing"
)

// GiveRole gives a person a role on everything.
func GiveRole(t *testing.T, db *TestDB, userID any, role string) {
	t.Helper()
	if _, err := db.Pool.Exec(context.Background(), `INSERT INTO access_grants (subject_id, role_key, reason) VALUES ($1, $2, 'fixture') ON CONFLICT DO NOTHING`, userID, role); err != nil {
		t.Fatalf("give role %s: %v", role, err)
	}
}

// GrantAccountRoles lets a fixture name the role of a person on the account row: from here on, what a test writes into
// users.role becomes the grant. The platform itself never writes the column (migration 0311 removed the copy of it),
// so this changes nothing the code under test does.
func GrantAccountRoles(t *testing.T, db *TestDB) {
	t.Helper()
	_, err := db.Pool.Exec(context.Background(), `
CREATE FUNCTION test_grant_account_role() RETURNS trigger
    LANGUAGE plpgsql AS
$$
BEGIN
    IF TG_OP = 'UPDATE' AND NEW.role IS NOT DISTINCT FROM OLD.role THEN
        RETURN NULL;
    END IF;
    DELETE FROM access_grants
    WHERE subject_type = 'user' AND subject_id = NEW.id AND role_key IN ('super_admin', 'admin', 'admin_viewer') AND role_key <> NEW.role;
    IF NEW.role IN ('super_admin', 'admin', 'admin_viewer') THEN
        INSERT INTO access_grants (subject_id, role_key, reason) VALUES (NEW.id, NEW.role, 'fixture') ON CONFLICT DO NOTHING;
    END IF;
    RETURN NULL;
END
$$;
CREATE TRIGGER test_grant_account_role AFTER INSERT OR UPDATE OF role ON users
    FOR EACH ROW EXECUTE FUNCTION test_grant_account_role();`)
	if err != nil {
		t.Fatalf("grant account roles: %v", err)
	}
}
