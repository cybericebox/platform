package postgres_test

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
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

	agExec(t, db, `UPDATE users SET status = 'active'`)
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

// A blocked and a deleted account are told nothing, whether the role is their own or a group's, at an event or on the
// whole platform; the records of who holds what still name a blocked one.
func TestAccessHoldings_BlockedAndDeletedAccountsGetNothing(t *testing.T) {
	ctx := context.Background()
	db := testhelpers.SetupTestDB(t)
	event := mustSeedEventForParticipants(t, db, "access-holdings-blocked").ID
	agExec(t, db, `INSERT INTO access_groups (id, name) VALUES ('00000000-0000-7000-8000-00000000f005', 'Staff')`)
	agExec(t, db, `INSERT INTO access_grants (subject_type, subject_id, role_key) VALUES ('group', '00000000-0000-7000-8000-00000000f005', 'super_admin')`)
	agExec(t, db, `INSERT INTO event_access_grants (event_id, subject_type, subject_id, role_key) VALUES ($1, 'group', '00000000-0000-7000-8000-00000000f005', 'event_manager')`, event)

	for _, state := range []string{"blocked", "deleted"} {
		own := mustSeedUser(t, db, "holdings-"+state+"-own@test.test")
		member := mustSeedUser(t, db, "holdings-"+state+"-member@test.test")
		agExec(t, db, `INSERT INTO access_grants (subject_id, role_key) VALUES ($1, 'super_admin')`, own)
		agExec(t, db, `INSERT INTO event_access_grants (event_id, subject_id, role_key) VALUES ($1, $2, 'event_manager')`, event, own)
		agExec(t, db, `INSERT INTO access_group_members (group_id, user_id) VALUES ('00000000-0000-7000-8000-00000000f005', $1)`, member)
		agExec(t, db, `UPDATE users SET status = 'active' WHERE id = ANY ($1)`, []string{own.String(), member.String()})
		// In use, both are told; this is what blocking and deleting take away.
		told, err := db.Queries.ListEventRightHolderUserIDs(ctx, postgres.ListEventRightHolderUserIDsParams{EventID: event, RightKey: string(rights.EventOpen)})
		if err != nil || len(told) != 2 {
			t.Fatalf("%s, before: %v %v", state, told, err)
		}
		if state == "blocked" {
			agExec(t, db, `UPDATE users SET status = 'blocked' WHERE id = ANY ($1)`, []string{own.String(), member.String()})
		} else {
			agExec(t, db, `UPDATE users SET deleted_at = now() WHERE id = ANY ($1)`, []string{own.String(), member.String()})
		}
	}

	atEvent, err := db.Queries.ListEventRightHolderUserIDs(ctx, postgres.ListEventRightHolderUserIDsParams{EventID: event, RightKey: string(rights.EventOpen)})
	if err != nil || len(atEvent) != 0 {
		t.Errorf("at the event: %v %v", atEvent, err)
	}
	onPlatform, err := db.Queries.ListRightHolderUserIDs(ctx, string(rights.InfraOperate))
	if err != nil || len(onPlatform) != 0 {
		t.Errorf("on the platform: %v %v", onPlatform, err)
	}
	stands, err := db.Queries.ListEventStandRecipients(ctx, standRecipients(event))
	if err != nil || len(stands) != 0 {
		t.Errorf("stand recipients: %v %v", stands, err)
	}
	emails, err := db.Queries.ListRightHolderEmails(ctx, string(rights.ErrorsView))
	if err != nil || len(emails) != 0 {
		t.Errorf("error journal addresses: %v %v", emails, err)
	}
	if n := agScalar(t, db, `SELECT count(DISTINCT user_id) FROM access_granted WHERE event_id = $1`, event); n != 4 {
		t.Errorf("records name %d holders at the event, want the four", n)
	}
}

// The organizer lists name accounts in use only; the journal keeps the name of a blocked person.
func TestAccessHoldings_OrganizerListsAndJournalNames(t *testing.T) {
	ctx := context.Background()
	db := testhelpers.SetupTestDB(t)
	event := mustSeedEventForParticipants(t, db, "access-holdings-lists").ID
	kept := mustSeedUser(t, db, "holdings-kept@test.test")
	blocked := mustSeedUser(t, db, "holdings-gone@test.test")
	agExec(t, db, `UPDATE users SET status = 'active', first_name = 'Olha'`)
	for _, user := range []uuid.UUID{kept, blocked} {
		agExec(t, db, `INSERT INTO event_access_grants (event_id, subject_id, role_key) VALUES ($1, $2, 'event_manager')`, event, user)
	}
	agExec(t, db, `UPDATE users SET status = 'blocked' WHERE id = $1`, blocked)

	organizers, err := db.Queries.ListEventOrganizers(ctx)
	if err != nil || len(organizers) != 1 || organizers[0].ID != kept {
		t.Errorf("organizers = %v, %v; want only the account in use", organizers, err)
	}
	labels, err := db.Queries.ListEventJournalLabels(ctx, postgres.ListEventJournalLabelsParams{
		EventID: event, WithPeople: true, PersonIds: []uuid.UUID{blocked},
	})
	if err != nil || len(labels) != 1 || labels[0].ID != blocked {
		t.Errorf("journal labels = %v, %v; want the blocked person by name", labels, err)
	}
}
