package postgres_test

import (
	"context"
	"testing"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventTaskMarkRepo"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
)

// A mark stands on the task of the event's own version, takes a new comment in place, stays as history when taken off and
// carries no link to the event, so it is kept when the event is deleted.
func TestExerciseTaskMarks_StandOnTheVersionAndOutliveTheEvent(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	f := ltSeed(t, db, "taskmark")
	marks := eventTaskMarkRepo.New(db.Queries)

	var attachment uuid.UUID
	if err := db.Pool.QueryRow(ctx, `SELECT event_exercise_id FROM event_challenges WHERE id = $1`, f.challenge).Scan(&attachment); err != nil {
		t.Fatal(err)
	}
	if n, err := marks.Set(ctx, uuid.Must(uuid.NewV7()), attachment, f.challenge, "not mine", uuid.Nil, anStart); err != nil || n != 0 {
		t.Fatalf("a task of another event: n=%d err=%v", n, err)
	}
	for _, comment := range []string{"wrong flag", "wrong file"} {
		if n, err := marks.Set(ctx, f.event, attachment, f.challenge, comment, uuid.Nil, anStart); err != nil || n != 1 {
			t.Fatalf("mark: n=%d err=%v", n, err)
		}
	}
	standing, err := marks.Standing(ctx, f.event)
	if err != nil || len(standing) != 1 || standing[0].Comment != "wrong file" {
		t.Fatalf("standing=%v err=%v", standing, err)
	}
	if n, err := marks.Clear(ctx, f.event, f.challenge, uuid.Nil, anStart); err != nil || n != 1 {
		t.Fatalf("clear: n=%d err=%v", n, err)
	}
	if standing, err = marks.Standing(ctx, f.event); err != nil || len(standing) != 0 {
		t.Fatalf("cleared: standing=%v err=%v", standing, err)
	}
	if n, err := marks.Set(ctx, f.event, attachment, f.challenge, "again", uuid.Nil, anStart); err != nil || n != 1 {
		t.Fatalf("mark again: n=%d err=%v", n, err)
	}
	var kept int
	if err := db.Pool.QueryRow(ctx, `SELECT count(*) FROM exercise_task_flags f JOIN events e ON e.id = f.event_id AND e.name = f.event_name WHERE f.event_id = $1`, f.event).Scan(&kept); err != nil || kept != 2 {
		t.Fatalf("history=%d err=%v", kept, err)
	}
}
