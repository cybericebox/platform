package postgres_test

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/participantRepo"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
)

// The organiser sees for a pending invitation what became of its mail: nothing queued, waiting, taken by our mail server,
// failed, held back, or unknown (the record of the mail is gone). Only the newest dispatch of this event to this person
// counts.
func TestInvitationMailState_FollowsTheNewestDispatchOfThisEvent(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	event := mustSeedEventForParticipants(t, db, "mailstate")
	other := mustSeedEventForParticipants(t, db, "mailstate2")
	inviter := mustSeedUser(t, db, "ms-inviter@test.test")
	participants := participantRepo.New(db.Queries)
	names := []string{"none", "waiting", "started", "accepted", "failed", "deferred", "resent", "otherEvent", "noChannel", "purged", "wrongType"}
	people := map[string]uuid.UUID{}
	for _, name := range names {
		id := mustSeedUser(t, db, "ms-"+name+"@test.test")
		people[name] = id
		if _, _, err := participants.Invite(ctx, event.ID, id, inviter, uuid.NullUUID{}, epNow); err != nil {
			t.Fatal(err)
		}
	}
	// "purged": the invitation was sent, its dispatch has been cleaned away.
	if _, err := participants.MarkInvitationSent(ctx, event.ID, people["purged"], epNow); err != nil {
		t.Fatal(err)
	}
	dispatch := func(user, eventID uuid.UUID, typ, dispatchStatus, target string, age time.Duration) {
		id := uuid.Must(uuid.NewV7())
		if _, err := db.Pool.Exec(ctx, `INSERT INTO notification_dispatches (id, notification_type, recipient_user_id, status, scope_event_id, created_at)
			VALUES ($1, $2, $3, $4, $5, now() - $6::interval)`, id, typ, user, dispatchStatus, eventID, age.String()); err != nil {
			t.Fatal(err)
		}
		if target != "" {
			if _, err := db.Pool.Exec(ctx, `INSERT INTO notification_dispatch_targets (dispatch_id, channel, status) VALUES ($1, 'email', $2)`, id, target); err != nil {
				t.Fatal(err)
			}
		}
	}
	const invitation = "participant.invitation.sent"
	dispatch(people["waiting"], event.ID, invitation, "pending", "", time.Minute)
	dispatch(people["started"], event.ID, invitation, "started", "", time.Minute)
	dispatch(people["accepted"], event.ID, "participant.team_invitation.sent", "done", "done", time.Minute)
	dispatch(people["failed"], event.ID, invitation, "done", "error", time.Minute)
	dispatch(people["deferred"], event.ID, invitation, "started", "deferred", time.Minute)
	dispatch(people["resent"], event.ID, invitation, "done", "error", time.Hour)
	dispatch(people["resent"], event.ID, invitation, "done", "done", time.Minute)
	dispatch(people["otherEvent"], other.ID, invitation, "done", "done", time.Minute)
	dispatch(people["noChannel"], event.ID, invitation, "done", "", time.Minute)
	dispatch(people["wrongType"], event.ID, "participant.invitation.expired", "done", "done", time.Minute)

	want := map[string]string{
		"none": "none", "waiting": "waiting", "started": "waiting", "accepted": "accepted", "failed": "failed", "deferred": "deferred",
		"resent": "accepted", "otherEvent": "none", "noChannel": "none", "purged": "unknown", "wrongType": "none",
	}
	rows, err := participants.List(ctx, event.ID, nil, participantRepo.KindInvitations, "", nil, epCursorSentinelTime, epMaxUUID, 50, false)
	if err != nil {
		t.Fatal(err)
	}
	if len(rows) != len(want) {
		t.Fatalf("invitations = %d, want %d", len(rows), len(want))
	}
	// The counters of the same states: every invited account here was made incomplete by the seed helper or is active; count what the rows say.
	counts, err := participants.CountKinds(ctx, event.ID)
	if err != nil {
		t.Fatal(err)
	}
	if counts.MailFailed != 1 || counts.Invitations != int64(len(want)) {
		t.Errorf("counts = %+v, want one failed mail among %d invitations", counts, len(want))
	}
	var incomplete int64
	if err = db.Pool.QueryRow(ctx, `SELECT count(*) FROM event_participants p JOIN users u ON u.id = p.user_id WHERE p.event_id = $1 AND p.invited AND p.status = 1 AND u.status = 'incomplete'`, event.ID).Scan(&incomplete); err != nil {
		t.Fatal(err)
	}
	if counts.NotRegistered != incomplete {
		t.Errorf("NotRegistered = %d, want %d", counts.NotRegistered, incomplete)
	}
	for name, id := range people {
		for _, row := range rows {
			if row.Participant.UserID == id && row.InvitationMail != want[name] {
				t.Errorf("%s: invitation mail = %q, want %q", name, row.InvitationMail, want[name])
			}
		}
	}
}
