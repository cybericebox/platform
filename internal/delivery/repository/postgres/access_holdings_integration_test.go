package postgres_test

import (
	"context"
	"testing"
	"time"

	"github.com/cybericebox/backend/internal/authz/rights"
	"github.com/cybericebox/backend/internal/delivery/repository/postgres"
	"github.com/cybericebox/backend/internal/testhelpers"
)

// What the lists read: a person's own roles and those of their groups, without expired grants and archived groups; an
// account that holds a role is not removed for inactivity, one whose only event is archived is.
func TestAccessHoldings_ListsAndRetention(t *testing.T) {
	ctx := context.Background()
	db := testhelpers.SetupTestDB(t)
	event := mustSeedEventForParticipants(t, db, "access-holdings").ID
	own := mustSeedUser(t, db, "holdings-own@test.test")
	member := mustSeedUser(t, db, "holdings-member@test.test")
	lapsed := mustSeedUser(t, db, "holdings-lapsed@test.test")
	agExec(t, db, `INSERT INTO event_access_grants (event_id, subject_id, role_key) VALUES ($1, $2, 'event_jury')`, event, own)
	agExec(t, db, `INSERT INTO access_groups (id, name) VALUES ('00000000-0000-7000-8000-00000000f004', 'Content')`)
	agExec(t, db, `INSERT INTO access_group_members (group_id, user_id) VALUES ('00000000-0000-7000-8000-00000000f004', $1)`, member)
	agExec(t, db, `INSERT INTO event_access_grants (event_id, subject_type, subject_id, role_key) VALUES ($1, 'group', '00000000-0000-7000-8000-00000000f004', 'event_content')`, event)
	agExec(t, db, `INSERT INTO event_access_grants (event_id, subject_id, role_key, expires_at) VALUES ($1, $2, 'event_jury', now() - interval '1 minute')`, event, lapsed)

	staff := func() []any {
		t.Helper()
		ids, err := db.Queries.ListEventRightHolderUserIDs(ctx, postgres.ListEventRightHolderUserIDsParams{EventID: event, RightKey: string(rights.EventOpen)})
		if err != nil {
			t.Fatal(err)
		}
		out := make([]any, len(ids))
		for i, id := range ids {
			out[i] = id
		}
		return out
	}
	if got := staff(); len(got) != 2 {
		t.Fatalf("staff = %v, want the juror and the member of the group", got)
	}

	// Inactive accounts: only the one without a live role is to be warned.
	agExec(t, db, `UPDATE events SET archive_at = now() + interval '1 day' WHERE id = $1`, event)
	agExec(t, db, `UPDATE users SET last_seen = now() - interval '10 years', created_at = now() - interval '10 years'`)
	toWarn := func() map[string]bool {
		t.Helper()
		rows, err := db.Queries.ListInactiveAccountsToWarn(ctx, postgres.ListInactiveAccountsToWarnParams{
			InactiveSince: time.Now().AddDate(-1, 0, 0), BatchSize: 100,
		})
		if err != nil {
			t.Fatal(err)
		}
		out := map[string]bool{}
		for _, r := range rows {
			out[r.ID.String()] = true
		}
		return out
	}
	warned := toWarn()
	if warned[own.String()] || warned[member.String()] || !warned[lapsed.String()] {
		t.Fatalf("to warn = %v", warned)
	}

	agExec(t, db, `UPDATE events SET archive_at = now() - interval '1 day' WHERE id = $1`, event)
	if warned = toWarn(); !warned[own.String()] || !warned[member.String()] {
		t.Fatalf("after the archive a role at the event keeps nobody: %v", warned)
	}
	agExec(t, db, `UPDATE access_groups SET archived_at = now()`)
	if got := staff(); len(got) != 1 {
		t.Fatalf("an archived group gives nothing: %v", got)
	}
}
