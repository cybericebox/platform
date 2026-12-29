package postgres_test

import (
	"context"
	"testing"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/participantRepo"
	participantModel "github.com/cybericebox/platform/backend/internal/model/participant"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
)

// The organiser adds a removed person again: the row is pending once more; a person the jury excluded stays out.
func TestReaddRemovedParticipant(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	event := mustSeedEventForParticipants(t, db, "readd")
	manager := mustSeedUser(t, db, "readd-manager@test.test")
	member := mustSeedUser(t, db, "readd-member@test.test")
	repo := participantRepo.New(db.Queries)
	if _, _, err := repo.Invite(ctx, event.ID, member, manager, uuid.NullUUID{}, epNow); err != nil {
		t.Fatal(err)
	}
	// A person who takes part, or is waiting, is not touched.
	if _, ok, err := repo.Readd(ctx, event.ID, member, manager, uuid.NullUUID{}); err != nil || ok {
		t.Fatalf("readd of a pending person: ok=%v err=%v", ok, err)
	}
	remove := func() {
		if _, err := db.Pool.Exec(ctx, `UPDATE event_participants SET status = 3, decided_at = $3 WHERE event_id = $1 AND user_id = $2`, event.ID, member, epNow); err != nil {
			t.Fatal(err)
		}
	}
	remove()
	back, ok, err := repo.Readd(ctx, event.ID, member, manager, uuid.NullUUID{})
	if err != nil || !ok {
		t.Fatalf("readd: ok=%v err=%v", ok, err)
	}
	if back.Status != participantModel.StatusPending || !back.Invited || back.DecidedAt != nil || back.TeamID != nil {
		t.Fatalf("readded row: %+v", back)
	}

	remove()
	caseID := uuid.Must(uuid.NewV7())
	if _, err = db.Pool.Exec(ctx, `INSERT INTO fair_play_cases (id, event_id, rule, level, case_key, status, opened_at, updated_at, outcome, decided_at)
		VALUES ($1, $2, 'manual', 'check', 'readd', 'decided', $3, $3, 5, $3)`, caseID, event.ID, epNow); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Pool.Exec(ctx, `INSERT INTO fair_play_case_decisions (id, case_id, kind, outcome, decided_at, target_user_id)
		VALUES ($1, $2, 'decision', 5, $3, $4)`, uuid.Must(uuid.NewV7()), caseID, epNow, member); err != nil {
		t.Fatal(err)
	}
	if _, ok, err = repo.Readd(ctx, event.ID, member, manager, uuid.NullUUID{}); err != nil || ok {
		t.Fatalf("readd of a person the jury excluded: ok=%v err=%v", ok, err)
	}
}
