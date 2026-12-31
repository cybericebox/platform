package seed_test

import (
	"bytes"
	"context"
	"testing"

	"github.com/cybericebox/platform/backend/internal/seed"
)

// The people the catalog is looked at with: added once, to accounts that exist, and gone with the rest of the seed.
func TestSeedCatalogPeople(t *testing.T) {
	seeder, db := newSeeder(t)
	ctx := context.Background()
	var out bytes.Buffer
	opts := options(t, &out)
	if _, err := seeder.Seed(ctx, opts); err != nil {
		t.Fatalf("seed: %v", err)
	}
	users := count(t, db, `SELECT count(*) FROM users`)
	for run := 1; run <= 2; run++ {
		if _, err := seeder.SeedCatalogPeople(ctx, true, &out); err != nil {
			t.Fatalf("run %d: %v", run, err)
		}
		for query, want := range map[string]int{
			`SELECT count(*) FROM access_grants WHERE role_key = 'cyberbrain_user'`:                                                   1,
			`SELECT count(*) FROM module_access_grants WHERE role_key IN ('module_uses', 'catalog_reader') AND subject_type = 'user'`: 2,
			`SELECT count(*) FROM exercise_proposals WHERE status = 0`:                                                                2,
			`SELECT count(*) FROM exercise_proposals WHERE status = 1`:                                                                2,
			`SELECT count(*) FROM exercise_proposals WHERE status = 3`:                                                                1,
			`SELECT count(*) FROM exercise_proposals WHERE status = 2`:                                                                1,
			`SELECT count(*) FROM module_access_grants WHERE subject_type = 'all_events'`:                                             2,
			`SELECT count(*) FROM exercises WHERE name = '[seed] Stand Scripts' AND exercise_has_infrastructure(id)`:                  1,
		} {
			if got := count(t, db, query); got != want {
				t.Errorf("run %d: %s = %d, want %d", run, query, got, want)
			}
		}
		if got := count(t, db, `SELECT count(*) FROM users`); got != users {
			t.Errorf("run %d: %d accounts, want %d", run, got, users)
		}
	}
	// Without the access flag the rights go, the modules and proposals stay.
	if _, err := seeder.SeedCatalogPeople(ctx, false, &out); err != nil {
		t.Fatalf("take back: %v", err)
	}
	if got := count(t, db, `SELECT (SELECT count(*) FROM access_grants WHERE role_key = 'cyberbrain_user') + (SELECT count(*) FROM module_access_grants WHERE role_key IN ('module_uses', 'catalog_reader') AND subject_type = 'user')`); got != 0 {
		t.Errorf("rights left: %d", got)
	}
	if got := count(t, db, `SELECT count(*) FROM exercise_proposals`); got != 6 {
		t.Errorf("proposals = %d", got)
	}
	if _, err := seeder.Cleanup(ctx, seed.Options{EventTag: opts.EventTag, Out: &out, CredentialsPath: opts.CredentialsPath}); err != nil {
		t.Fatalf("cleanup: %v", err)
	}
}
