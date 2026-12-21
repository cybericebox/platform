package postgres_test

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/backend/internal/delivery/repository/participantRepo"
	"github.com/cybericebox/backend/internal/testhelpers"
)

// The organiser sees for a pending invitation what became of its mail: none queued, waiting, taken by our mail server,
// failed. Only the newest dispatch of this event counts, and only dispatches to this person.
func TestInvitationMailState_FollowsTheNewestDispatchOfThisEvent(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	event := mustSeedEventForParticipants(t, db, "mailstate")
	other := mustSeedEventForParticipants(t, db, "mailstate2")
	inviter := mustSeedUser(t, db, "ms-inviter@test.test")
	participants := participantRepo.New(db.Queries)
	people := map[string]uuid.UUID{}
	for _, name := range []string{"none", "waiting", "accepted", "failed", "resent", "otherEvent"} {
		id := mustSeedUser(t, db, "ms-"+name+"@test.test")
		people[name] = id
		if _, _, err := participants.Invite(ctx, event.ID, id, inviter, uuid.NullUUID{}, epNow); err != nil {
			t.Fatal(err)
		}
	}
	dispatch := func(user uuid.UUID, eventID uuid.UUID, typ, status, target string, age time.Duration) {
		id := uuid.Must(uuid.NewV7())
		if _, err := db.Pool.Exec(ctx, `INSERT INTO notification_dispatches (id, notification_type, recipient_user_id, status, scope_event_id, created_at)
			VALUES ($1, $2, $3, 'done', $4, now() - $5::interval)`, id, typ, user, eventID, age.String()); err != nil {
			t.Fatal(err)
		}
		if target != "" {
			if _, err := db.Pool.Exec(ctx, `INSERT INTO notification_dispatch_targets (dispatch_id, channel, status) VALUES ($1, 'email', $2)`, id, target); err != nil {
				t.Fatal(err)
			}
		}
		_ = status
	}
	dispatch(people["waiting"], event.ID, "participant.invitation.sent", "", "", time.Minute)
	dispatch(people["accepted"], event.ID, "participant.team_invitation.sent", "", "done", time.Minute)
	dispatch(people["failed"], event.ID, "participant.invitation.sent", "", "error", time.Minute)
	dispatch(people["resent"], event.ID, "participant.invitation.sent", "", "error", time.Hour)
	dispatch(people["resent"], event.ID, "participant.invitation.sent", "", "done", time.Minute)
	dispatch(people["otherEvent"], other.ID, "participant.invitation.sent", "", "done", time.Minute)
	dispatch(people["none"], event.ID, "participant.invitation.expired", "", "done", time.Minute)

	want := map[string]string{"none": "none", "waiting": "waiting", "accepted": "accepted", "failed": "failed", "resent": "accepted", "otherEvent": "none"}
	rows, err := participants.List(ctx, event.ID, -1, participantRepo.KindInvitations, "", nil, epCursorSentinelTime, epMaxUUID, 50, false)
	if err != nil {
		t.Fatal(err)
	}
	if len(rows) != len(want) {
		t.Fatalf("invitations = %d, want %d", len(rows), len(want))
	}
	for name, id := range people {
		for _, row := range rows {
			if row.Participant.UserID == id && row.InvitationMail != want[name] {
				t.Errorf("%s: invitation mail = %q, want %q", name, row.InvitationMail, want[name])
			}
		}
	}
}
