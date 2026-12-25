package adminAudit_test

import (
	"context"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventTeamRepo"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventTeamModel "github.com/cybericebox/platform/backend/internal/model/eventTeam"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
	"github.com/cybericebox/platform/backend/internal/useCase/adminAudit"
)

// The names of an entry: kept when the object is deleted, never kept for a person, and searchable.
func TestEntriesKeepTheNamesOfTheirTargets(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	uc := adminAudit.New(db.Queries)
	now := time.Now()

	actor := mustUser(t, db, "names-actor@test.test")
	person := mustUser(t, db, "names-person@test.test")
	rtExec(t, db, `UPDATE users SET first_name = 'Olena', last_name = 'Koval' WHERE id = $1`, person)

	e, err := eventModel.NewEvent("names", "Spring Cup", now, now.AddDate(1, 0, 0), actor, now)
	if err != nil {
		t.Fatal(err)
	}
	event, err := eventRepo.New(db.Queries).Create(ctx, e)
	if err != nil {
		t.Fatal(err)
	}
	solo, err := eventTeamModel.NewIndividual(event.ID, person, "Solo-1", uuid.Must(uuid.NewV4()).String(), now)
	if err != nil {
		t.Fatal(err)
	}
	team, err := eventTeamRepo.New(db.Queries).Create(ctx, solo)
	if err != nil {
		t.Fatal(err)
	}
	group, grant := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	rtExec(t, db, `INSERT INTO access_groups (id, name) VALUES ($1, 'Jury 2026')`, group)
	rtExec(t, db, `INSERT INTO access_grants (id, subject_id, role_key) VALUES ($1, $2, 'admin')`, grant, person)
	var roleName string
	if err = db.Pool.QueryRow(ctx, `SELECT name FROM access_roles WHERE key = 'admin'`).Scan(&roleName); err != nil {
		t.Fatal(err)
	}

	route := "/api/events/:id/manage/teams/:teamID"
	target := "id:" + event.ID.String() + " teamID:" + team.ID.String() + " group:" + group.String() +
		" grant:" + grant.String() + " userID:" + person.String() + " role:admin"
	// What the middleware does around a delete: read, act, record.
	known := uc.SnapshotTargets(ctx, route, target)
	rtExec(t, db, `DELETE FROM access_groups WHERE id = $1`, group)
	rtExec(t, db, `DELETE FROM access_grants WHERE id = $1`, grant)
	if err = uc.RecordAdminAction(ctx, adminAudit.Entry{
		ActorID: actor, Permission: "self", Method: "DELETE", Route: route, ResponseStatus: 200,
		Target: target, Known: known,
	}); err != nil {
		t.Fatal(err)
	}

	list := func(f adminAudit.Filter) []adminAudit.Target {
		t.Helper()
		page, listErr := uc.ListAdminActions(ctx, f)
		if listErr != nil {
			t.Fatal(listErr)
		}
		if len(page.Items) == 0 {
			return nil
		}
		targets, targetsErr := uc.TargetsOf(ctx, page.Items)
		if targetsErr != nil {
			t.Fatal(targetsErr)
		}
		var stored string
		if err := db.Pool.QueryRow(ctx, `SELECT target_names::text FROM admin_audit_log`).Scan(&stored); err != nil {
			t.Fatal(err)
		}
		for _, private := range []string{"Olena", "Koval", "@test.test"} {
			if strings.Contains(stored, private) {
				t.Fatalf("a person's data is stored: %s", stored)
			}
		}
		return targets[0]
	}

	want := []adminAudit.Target{
		{Kind: "event", ID: event.ID.String(), Name: "Spring Cup", Exists: true},
		{Kind: "team", ID: team.ID.String(), Name: "Olena Koval", Exists: true},
		{Kind: "group", ID: group.String(), Name: "Jury 2026"},
		{Kind: "grant", ID: grant.String(), Name: roleName + " — Olena Koval"},
		{Kind: "user", ID: person.String(), Name: "Olena Koval", Exists: true},
		{Kind: "role", ID: "admin", Name: roleName, Exists: true},
	}
	if got := list(adminAudit.Filter{}); !slices.Equal(got, want) {
		t.Fatalf("targets:\n%v\nwant\n%v", got, want)
	}

	for name, matches := range map[string]bool{"spring": true, "JURY": true, "olena kov": true, "autumn": false} {
		if n, countErr := uc.CountAdminActions(ctx, adminAudit.Filter{TargetName: name}); countErr != nil || (n == 1) != matches {
			t.Errorf("targetName %q: %d %v", name, n, countErr)
		}
		if got := list(adminAudit.Filter{TargetName: name}); (got != nil) != matches {
			t.Errorf("targetName %q lists %v", name, got)
		}
	}

	// A deleted account leaves no name anywhere in the journal.
	rtExec(t, db, `UPDATE users SET deleted_at = now(), first_name = '', last_name = '' WHERE id = $1`, person)
	for _, got := range list(adminAudit.Filter{}) {
		if strings.Contains(got.Name, "Olena") || (got.Kind == "user" && (got.Name != "" || got.Exists)) {
			t.Errorf("after the account is deleted: %+v", got)
		}
	}
}
