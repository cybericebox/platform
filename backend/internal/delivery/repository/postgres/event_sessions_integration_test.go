package postgres_test

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
)

// GetEventSessionState finds every way a person can be staff, and RevokeUserEventSessions leaves the normal sessions.
func TestEventSessionQueries(t *testing.T) {
	ctx := context.Background()
	db := testhelpers.SetupTestDB(t)
	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := db.Pool.Exec(ctx, sql, args...); err != nil {
			t.Fatalf("%s: %v", sql, err)
		}
	}
	event, otherEvent := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	now := time.Now()
	for i, id := range []uuid.UUID{event, otherEvent} {
		if _, err := db.Queries.CreateEvent(ctx, postgres.CreateEventParams{
			ID: id, Tag: []string{"ctf", "other"}[i], Name: "Event", InternalName: "Event", AvailableFrom: now,
		}); err != nil {
			t.Fatalf("create event: %v", err)
		}
	}
	person := func() uuid.UUID {
		id := uuid.Must(uuid.NewV7())
		exec(`INSERT INTO users (id, email, role, status) VALUES ($1, $2, 'user', 'active')`, id, id.String()+"@example.test")
		return id
	}
	state := func(user uuid.UUID) postgres.GetEventSessionStateRow {
		t.Helper()
		row, err := db.Queries.GetEventSessionState(ctx, postgres.GetEventSessionStateParams{UserID: user, EventID: event})
		if err != nil {
			t.Fatalf("state: %v", err)
		}
		return row
	}

	plain := person()
	if got := state(plain); got.IsStaff || got.ParticipantStatus != 0 || got.Invited || got.Tag != "ctf" {
		t.Fatalf("plain person: %+v", got)
	}
	if state(plain).SignInCodeEnabled {
		t.Fatal("the entry code is off by default")
	}
	exec(`INSERT INTO event_participants (event_id, user_id, status, created_at, invited) VALUES ($1, $2, 1, now(), true)`, event, plain)
	if got := state(plain); got.ParticipantStatus != 1 || !got.Invited {
		t.Fatalf("invited person: %+v", got)
	}

	group := uuid.Must(uuid.NewV7())
	exec(`INSERT INTO access_groups (id, name) VALUES ($1, 'Jury')`, group)
	exec(`INSERT INTO access_grants (subject_type, subject_id, role_key) VALUES ('group', $1, 'admin_viewer')`, group)
	staff := map[string]func(uuid.UUID){
		"manager of another event": func(u uuid.UUID) {
			exec(`INSERT INTO event_access_grants (event_id, subject_id, role_key, granted_at) VALUES ($1, $2, 'event_moderator', now())`, otherEvent, u)
		},
		"platform grant": func(u uuid.UUID) {
			exec(`INSERT INTO access_grants (subject_id, role_key) VALUES ($1, 'admin_viewer')`, u)
		},
		"event grant": func(u uuid.UUID) {
			exec(`INSERT INTO event_access_grants (event_id, subject_id, role_key) VALUES ($1, $2, 'event_observer')`, otherEvent, u)
		},
		"group grant": func(u uuid.UUID) {
			exec(`INSERT INTO access_group_members (group_id, user_id) VALUES ($1, $2)`, group, u)
		},
	}
	for name, grant := range staff {
		user := person()
		grant(user)
		if !state(user).IsStaff {
			t.Errorf("%s: not seen as staff", name)
		}
	}
	expired := person()
	exec(`INSERT INTO access_grants (subject_id, role_key, expires_at) VALUES ($1, 'admin_viewer', now() - interval '1 minute')`, expired)
	if state(expired).IsStaff {
		t.Error("an expired grant makes nobody staff")
	}

	sessions := map[string]uuid.NullUUID{"normal": {}, "event": {UUID: event, Valid: true}, "other event": {UUID: otherEvent, Valid: true}}
	ids := map[string]uuid.UUID{}
	for name, eventID := range sessions {
		row, err := db.Queries.CreateSession(ctx, postgres.CreateSessionParams{
			ID: uuid.Must(uuid.NewV7()), UserID: plain, ExpiresAt: now.Add(time.Hour), LastSeen: now, CreatedAt: now, Metadata: []byte("{}"), EventID: eventID,
		})
		if err != nil {
			t.Fatalf("create session: %v", err)
		}
		ids[name] = row.ID
	}
	gone, err := db.Queries.RevokeUserEventSessions(ctx, postgres.RevokeUserEventSessionsParams{OwnerID: plain, EventID: event, AbsoluteSecs: 3600, IdleSecs: 3600})
	if err != nil || len(gone) != 1 || gone[0].SessionID != ids["event"] {
		t.Fatalf("revoked %+v err %v", gone, err)
	}
	left, err := db.Queries.GetSessionsByUser(ctx, plain)
	if err != nil || len(left) != 2 {
		t.Fatalf("left %d err %v", len(left), err)
	}
}
