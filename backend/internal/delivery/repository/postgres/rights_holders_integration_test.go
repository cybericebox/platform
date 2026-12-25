package postgres_test

import (
	"context"
	"testing"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/rightsRepo"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
)

// Only an account in use holds anything, whether the role is its own or a group's: blocking or deleting it takes every
// right away at once, for a request and for a job that acts in the person's name.
func TestAnAccountOutOfUseHoldsNoRights(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	store := rightsRepo.New(db.Queries)
	event := mustSeedEventForParticipants(t, db, "rights-holders").ID
	person := mustSeedUser(t, db, "rights-holder@test.test")
	group := uuid.Must(uuid.NewV7())
	agExec(t, db, `INSERT INTO access_groups (id, name) VALUES ($1, 'holders')`, group)
	agExec(t, db, `INSERT INTO access_group_members (group_id, user_id) VALUES ($1, $2)`, group, person)
	agExec(t, db, `INSERT INTO access_grants (subject_type, subject_id, role_key) VALUES ('user', $1, 'admin_viewer')`, person)
	agExec(t, db, `INSERT INTO event_access_grants (event_id, subject_type, subject_id, role_key) VALUES ($1, 'group', $2, 'event_jury')`, event, group)

	for _, tc := range []struct {
		state, change string
		holds         bool
	}{
		{"not set up", `UPDATE users SET status = 'incomplete' WHERE id = $1`, false},
		{"active", `UPDATE users SET status = 'active' WHERE id = $1`, true},
		{"blocked", `UPDATE users SET status = 'blocked' WHERE id = $1`, false},
		{"deleted", `UPDATE users SET status = 'active', deleted_at = now() WHERE id = $1`, false},
	} {
		agExec(t, db, tc.change, person)
		g, err := store.Grants(ctx, person)
		if err != nil {
			t.Fatal(err)
		}
		if got := len(g.All) == 1 && len(g.Events[event]) == 1; got != tc.holds || (!tc.holds && len(g.All)+len(g.Events)+len(g.Modules) != 0) {
			t.Errorf("%s: grants %+v, want held=%v", tc.state, g, tc.holds)
		}
	}
}
