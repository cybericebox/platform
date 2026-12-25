package adminAudit_test

import (
	"context"
	"os"
	"slices"
	"strings"
	"testing"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/testhelpers"
	"github.com/cybericebox/platform/backend/internal/useCase/adminAudit"
)

// The kind filter finds the entries written before it the same way as new ones: the migration reads the kinds of a
// target as targetRefs does, for every audited route and every token handlers write.
func TestOldEntriesGetTheSameKindsAsNewOnes(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	migration, err := os.ReadFile("../../delivery/repository/postgres/migrations/0322_admin_audit_target_names.up.sql")
	if err != nil {
		t.Fatal(err)
	}
	_, backfill, found := strings.Cut(string(migration), "UPDATE admin_audit_log a")
	backfill, _, _ = strings.Cut(backfill, "WHERE a.target <> '';")
	if !found {
		t.Fatal("no backfill in the migration")
	}
	routes, err := os.ReadFile("../../delivery/controller/http/handler/adminAudit/routes.txt")
	if err != nil {
		t.Fatal(err)
	}

	targets := map[string]string{
		"/api/x": "user:1 participant:2 team:3 event:4 exercise:5 agent:6 test-lab:7 challenge:8 device:web " +
			"resource_alarm:9 resource_change:10 resource_reservation:11 passkey:12 totp:13 second-factor:14 " +
			"dispatch:15 fairplay-finding:16 bulk:archive source:assistant role:admin",
	}
	for _, line := range strings.Fields(strings.ReplaceAll(string(routes), " ", "|")) {
		_, route, _ := strings.Cut(line, "|")
		var parts []string
		for _, segment := range strings.Split(route, "/") {
			if name, ok := strings.CutPrefix(segment, ":"); ok && strings.HasSuffix(strings.ToLower(name), "id") {
				parts = append(parts, name+":v")
			}
		}
		if len(parts) > 0 {
			targets[route] = strings.Join(parts, " ")
		}
	}
	actor := mustUser(t, db, "backfill@test.test")
	for route, target := range targets {
		rtExec(t, db, `INSERT INTO admin_audit_log (id, actor_id, permission, method, route, response_status, created_at, target)
VALUES ($1, $2, 'self', 'POST', $3, 200, now(), $4)`, uuid.Must(uuid.NewV7()), actor, route, target)
	}
	rtExec(t, db, "UPDATE admin_audit_log a"+backfill+"WHERE a.target <> '';")

	rows, err := db.Pool.Query(ctx, `SELECT route, target_kinds FROM admin_audit_log`)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	seen := 0
	for rows.Next() {
		var route string
		var got []string
		if err = rows.Scan(&route, &got); err != nil {
			t.Fatal(err)
		}
		want := adminAudit.TargetKindsOf(route, targets[route])
		slices.Sort(got)
		slices.Sort(want)
		if !slices.Equal(got, want) {
			t.Errorf("%s %q: %v, want %v", route, targets[route], got, want)
		}
		seen++
	}
	if seen != len(targets) || seen < 100 {
		t.Fatalf("checked %d of %d targets", seen, len(targets))
	}
}
