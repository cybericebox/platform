package event_test

import (
	"context"
	"strings"
	"testing"

	eventModel "github.com/cybericebox/backend/internal/model/event"
	"github.com/cybericebox/backend/internal/useCase/event"
)

// The weight of a part in the overall rating: 1 at first, any whole number 0..100, any time; a part that has begun needs the
// confirmation (the places change); the journal keeps the old and the new weight.
func TestStageRatingWeight(t *testing.T) {
	f := newStandFixture(t)
	ctx := context.Background()
	part := f.partFixture(t)
	if part.RatingWeight != 1 {
		t.Fatalf("the default weight = %d, want 1", part.RatingWeight)
	}
	three, over, zero := 3, 101, 0
	if _, err := f.uc.UpdateEventStage(ctx, f.eventID, part.ID, event.UpdateStageInput{RatingWeight: &over}); !f.is(err, eventModel.ErrEventStageRatingWeight.Err()) {
		t.Fatalf("a weight above 100 must be refused: %v", err)
	}
	got, err := f.uc.UpdateEventStage(ctx, f.eventID, part.ID, event.UpdateStageInput{RatingWeight: &three})
	if err != nil || got.RatingWeight != 3 {
		t.Fatalf("an upcoming part takes a weight without a confirmation: %+v %v", got, err)
	}

	// the part begins: the schedule is moved to the past (the part is open now)
	if _, err = f.db.Pool.Exec(ctx, `UPDATE event_stages SET start_mode = 0, started_at = NULL, planned_opens_at = NULL, planned_closes_at = NULL,
opens_at = (SELECT start_at FROM events LIMIT 1), closes_at = (SELECT start_at FROM events LIMIT 1) + interval '2 hours' WHERE id = $1`, part.ID); err != nil {
		t.Fatal(err)
	}
	if _, err = f.uc.UpdateEventStage(ctx, f.eventID, part.ID, event.UpdateStageInput{RatingWeight: &zero}); !f.is(err, eventModel.ErrEventStageRatingConfirm.Err()) {
		t.Fatalf("a new weight of a part that has begun needs the confirmation: %v", err)
	}
	got, err = f.uc.UpdateEventStage(ctx, f.eventID, part.ID, event.UpdateStageInput{RatingWeight: &zero, ConfirmRating: true})
	if err != nil || got.RatingWeight != 0 {
		t.Fatalf("confirmed: %+v %v", got, err)
	}
	// the same weight again is not a change: no confirmation, nothing to confirm
	if _, err = f.uc.UpdateEventStage(ctx, f.eventID, part.ID, event.UpdateStageInput{RatingWeight: &zero}); err != nil {
		t.Fatalf("the same weight is no change: %v", err)
	}
	found := false
	for _, item := range f.journal(t, event.JournalFilter{Action: "stage.updated"}) {
		if strings.Contains(strings.ReplaceAll(string(item.Before), " ", ""), `"rating_weight":3`) && strings.Contains(strings.ReplaceAll(string(item.After), " ", ""), `"rating_weight":0`) {
			found = true
		}
	}
	if !found {
		t.Fatal("the journal keeps the old and the new weight")
	}
}
