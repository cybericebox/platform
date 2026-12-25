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

// SetRole makes role the account role of a person: the other account roles are taken away, "user" leaves none.
func SetRole(t *testing.T, db *TestDB, userID any, role string) {
	t.Helper()
	if _, err := db.Pool.Exec(context.Background(), `DELETE FROM access_grants WHERE subject_type = 'user' AND subject_id = $1 AND role_key IN ('super_admin', 'admin', 'admin_viewer')`, userID); err != nil {
		t.Fatalf("take the account roles: %v", err)
	}
	if role != "user" {
		GiveRole(t, db, userID, role)
	}
}
