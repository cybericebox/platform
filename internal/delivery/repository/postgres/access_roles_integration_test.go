package postgres_test

import (
	"context"
	"slices"
	"testing"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/backend/internal/authz"
	"github.com/cybericebox/backend/internal/authz/rights"
	"github.com/cybericebox/backend/internal/delivery/repository/rightsRepo"
	"github.com/cybericebox/backend/internal/testhelpers"
)

// The migrations seed exactly the ready-made roles of the code: a right added to a role in the code needs the
// migration that adds it to the database.
func TestAccessRoles_SeedIsTheReadyRoles(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	stored, err := rightsRepo.New(db.Queries).Roles(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	byKey := map[string]rights.Role{}
	for _, r := range stored {
		byKey[r.Key] = r
	}
	ready := rights.ReadyRoles()
	if len(stored) != len(ready) {
		t.Errorf("stored roles = %d, ready roles = %d", len(stored), len(ready))
	}
	for _, want := range ready {
		got, ok := byKey[want.Key]
		if !ok {
			t.Errorf("role %s is not seeded", want.Key)
			continue
		}
		if got.Name != want.Name || got.Description != want.Description || got.Kind != want.Kind ||
			got.Builtin != want.Builtin || got.System != want.System {
			t.Errorf("role %s: stored %+v, want %+v", want.Key, got, want)
		}
		if !slices.Equal(got.Rights, want.Rights) {
			t.Errorf("role %s: rights differ, stored %v, want %v", want.Key, got.Rights, want.Rights)
		}
	}
	// Every role the current code can still grant has its row, or the foreign key would refuse the grant.
	for _, r := range authz.BuiltinRoles() {
		if r.Scope == authz.ScopeImplicit || r.Scope == authz.ScopePublic {
			continue
		}
		if _, ok := byKey[string(r.Name)]; !ok {
			t.Errorf("the built-in role %s of internal/authz has no row", r.Name)
		}
	}
}

func TestAccessRoles_CheckerReadsTheGrants(t *testing.T) {
	ctx := context.Background()
	db := testhelpers.SetupTestDB(t)
	event := mustSeedEventForParticipants(t, db, "access-roles").ID
	other := mustSeedEventForParticipants(t, db, "access-roles-other").ID
	user := mustSeedUser(t, db, "access-roles@test.test")
	member := mustSeedUser(t, db, "access-roles-member@test.test")
	agExec(t, db, `UPDATE users SET status = 'active'`)
	checker := rights.NewChecker(rightsRepo.New(db.Queries), rights.FactorsOff, nil)
	may := func(r rights.Right, o rights.Object) bool {
		t.Helper()
		ok, err := checker.Check(ctx, user, r, o)
		if err != nil {
			t.Fatal(err)
		}
		return ok
	}
	version := func(id any) int64 { return agScalar(t, db, `SELECT access_version FROM users WHERE id = $1`, id) }

	if may(rights.EventOpen, rights.Event(event)) {
		t.Fatal("no grant, no right")
	}

	// A role composed for one event, granted to a person there.
	agExec(t, db, `INSERT INTO access_roles (key, name, kind, event_id) VALUES ('custom_gate', 'Gate', 'event', $1)`, event)
	agExec(t, db, `INSERT INTO access_role_rights (role_key, right_key) VALUES ('custom_gate', 'event.see'), ('custom_gate', 'event.open')`)
	agExec(t, db, `INSERT INTO event_access_grants (event_id, subject_id, role_key) VALUES ($1, $2, 'custom_gate')`, event, user)
	if !may(rights.EventOpen, rights.Event(event)) || may(rights.EventOpen, rights.Event(other)) || may(rights.EventOpen, rights.All()) {
		t.Fatal("an event grant holds at its event only")
	}

	// A change of the role reaches the holder at once.
	before := version(user)
	agExec(t, db, `DELETE FROM access_role_rights WHERE role_key = 'custom_gate' AND right_key = 'event.open'`)
	if may(rights.EventOpen, rights.Event(event)) {
		t.Fatal("a right taken out of the role is gone")
	}
	if version(user) <= before {
		t.Fatal("a change of the rights of a role must move access_version of its holders")
	}

	// The role of one event is granted nowhere else.
	for name, sql := range map[string]string{
		"another event": `INSERT INTO event_access_grants (event_id, subject_id, role_key) VALUES ($1, $2, 'custom_gate')`,
		"the platform":  `INSERT INTO access_grants (subject_id, role_key) SELECT $2, 'custom_gate' WHERE $1::uuid IS NOT NULL`,
	} {
		if _, err := db.Pool.Exec(ctx, sql, other, user); err == nil {
			t.Fatalf("a role of one event was granted at %s", name)
		}
	}
	// A role nobody knows is not granted, and a granted role is not removed.
	if _, err := db.Pool.Exec(ctx, `INSERT INTO access_grants (subject_id, role_key) VALUES ($1, 'nothing')`, user); err == nil {
		t.Fatal("an unknown role was granted")
	}
	if _, err := db.Pool.Exec(ctx, `DELETE FROM access_roles WHERE key = 'custom_gate'`); err == nil {
		t.Fatal("a granted role was removed")
	}

	// Full access, through a group: every right, everywhere, until it expires.
	agExec(t, db, `INSERT INTO access_groups (id, name) VALUES ('00000000-0000-7000-8000-00000000f001', 'Owners')`)
	agExec(t, db, `INSERT INTO access_group_members (group_id, user_id) VALUES ('00000000-0000-7000-8000-00000000f001', $1)`, user)
	agExec(t, db, `INSERT INTO access_grants (subject_type, subject_id, role_key) VALUES ('group', '00000000-0000-7000-8000-00000000f001', 'super_admin')`)
	if !may(rights.SettingsEdit, rights.All()) || !may(rights.EventVerdictsDecide, rights.Event(other)) {
		t.Fatal("full access holds every right")
	}
	agExec(t, db, `UPDATE access_grants SET expires_at = $1 WHERE role_key = 'super_admin'`, time.Now().Add(-time.Minute))
	if may(rights.SettingsEdit, rights.All()) {
		t.Fatal("an expired grant holds nothing")
	}

	// A group grant moves the version of the member when the role changes.
	agExec(t, db, `INSERT INTO access_group_members (group_id, user_id) VALUES ('00000000-0000-7000-8000-00000000f001', $1)`, member)
	agExec(t, db, `INSERT INTO access_grants (subject_type, subject_id, role_key) VALUES ('group', '00000000-0000-7000-8000-00000000f001', 'support')`)
	before = version(member)
	agExec(t, db, `INSERT INTO access_role_rights (role_key, right_key) VALUES ('support', 'analytics.view')`)
	if version(member) <= before {
		t.Fatal("a change of the role must reach the members of the group")
	}

	// A role of one event goes with the event.
	agExec(t, db, `DELETE FROM events WHERE id = $1`, event)
	if n := agScalar(t, db, `SELECT count(*) FROM access_roles WHERE key = 'custom_gate'`); n != 0 {
		t.Fatal("the role of a deleted event stays")
	}
}

// One statement that changes many rights of a role moves access_version of each holder once, a person who holds the
// role both directly and through a group included.
func TestAccessRoles_OneStatementMovesTheVersionOnce(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	event := mustSeedEventForParticipants(t, db, "access-roles-once").ID
	direct := mustSeedUser(t, db, "access-roles-once@test.test")
	member := mustSeedUser(t, db, "access-roles-once-member@test.test")
	bystander := mustSeedUser(t, db, "access-roles-once-bystander@test.test")
	agExec(t, db, `INSERT INTO access_roles (key, name, kind) VALUES ('custom_many', 'Many', 'platform')`)
	agExec(t, db, `INSERT INTO access_groups (id, name) VALUES ('00000000-0000-7000-8000-00000000f002', 'Many')`)
	agExec(t, db, `INSERT INTO access_group_members (group_id, user_id) VALUES ('00000000-0000-7000-8000-00000000f002', $1), ('00000000-0000-7000-8000-00000000f002', $2)`, direct, member)
	agExec(t, db, `INSERT INTO access_grants (subject_id, role_key) VALUES ($1, 'custom_many')`, direct)
	agExec(t, db, `INSERT INTO event_access_grants (event_id, subject_type, subject_id, role_key) VALUES ($1, 'group', '00000000-0000-7000-8000-00000000f002', 'custom_many')`, event)

	versions := func() [3]int64 {
		var out [3]int64
		for i, id := range []any{direct, member, bystander} {
			out[i] = agScalar(t, db, `SELECT access_version FROM users WHERE id = $1`, id)
		}
		return out
	}
	for name, sql := range map[string]string{
		"added":   `INSERT INTO access_role_rights (role_key, right_key) SELECT 'custom_many', 'right.' || n FROM generate_series(1, 60) n`,
		"changed": `UPDATE access_role_rights SET right_key = right_key || '.x' WHERE role_key = 'custom_many'`,
		"removed": `DELETE FROM access_role_rights WHERE role_key = 'custom_many'`,
	} {
		if name != "added" {
			agExec(t, db, `INSERT INTO access_role_rights (role_key, right_key) VALUES ('custom_many', 'seed.' || $1) ON CONFLICT DO NOTHING`, name)
		}
		before := versions()
		agExec(t, db, sql)
		want := [3]int64{before[0] + 1, before[1] + 1, before[2]}
		if got := versions(); got != want {
			t.Errorf("%s: access_version = %v, want %v", name, got, want)
		}
	}
}

func TestAccessRoles_ModuleOwner(t *testing.T) {
	ctx := context.Background()
	db := testhelpers.SetupTestDB(t)
	repo := rightsRepo.New(db.Queries)
	event := mustSeedEventForParticipants(t, db, "access-roles-module").ID
	catalog, owned := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	agExec(t, db, `INSERT INTO exercises (id, name, created_at, updated_at) VALUES ($1, 'catalog', now(), now())`, catalog)
	agExec(t, db, `INSERT INTO exercises (id, name, created_at, updated_at, scope, owner_event_id) VALUES ($1, 'owned', now(), now(), 1, $2)`, owned, event)
	for id, want := range map[uuid.UUID]uuid.UUID{catalog: uuid.Nil, owned: event, uuid.Must(uuid.NewV7()): uuid.Nil} {
		got, err := repo.ModuleOwner(ctx, id)
		if err != nil || got != want {
			t.Errorf("owner of %s = %s, %v; want %s", id, got, err, want)
		}
	}
	if modules, err := repo.FileModules(ctx, uuid.Must(uuid.NewV7())); err != nil || len(modules) != 0 {
		t.Errorf("modules of a file nobody uses: %v %v", modules, err)
	}
}
