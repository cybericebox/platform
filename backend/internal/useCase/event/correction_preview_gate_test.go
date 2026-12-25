package event

import (
	"context"
	"errors"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5/pgconn"

	eventChallengeModel "github.com/cybericebox/platform/backend/internal/model/eventChallenge"
)

// One preview of an event at a time; another event is not held up; leaving frees the event.
func TestCorrectionPreviewsRunOneAtATimePerEvent(t *testing.T) {
	one, other := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	leave, ok := correctionPreviews.enter(one)
	if !ok {
		t.Fatal("the first preview must run")
	}
	if _, ok = correctionPreviews.enter(one); ok {
		t.Fatal("a second preview of the same event must wait")
	}
	leaveOther, ok := correctionPreviews.enter(other)
	if !ok {
		t.Fatal("a preview of another event must not wait")
	}
	leaveOther()

	uc := NewEventUseCase(Dependencies{})
	_, err := uc.PreviewWithdrawQuestion(context.Background(), QuestionCorrectionInput{EventID: one})
	if !errors.Is(err, eventChallengeModel.ErrCorrectionPreviewBusy.Err()) {
		t.Fatalf("the busy event answers 429: %v", err)
	}
	leave()
	if leave2, ok := correctionPreviews.enter(one); !ok {
		t.Fatal("the event is free again")
	} else {
		leave2()
	}
}

func TestPreviewTimedOut(t *testing.T) {
	for name, err := range map[string]error{
		"the database stopped the statement": &pgconn.PgError{Code: "57014", Message: "canceling statement due to statement timeout"},
		"the request ran out of time":        context.DeadlineExceeded,
		"wrapped":                            errors.Join(errors.New("platform"), context.DeadlineExceeded),
	} {
		if !previewTimedOut(err) {
			t.Errorf("%s must count as too slow", name)
		}
	}
	if previewTimedOut(errors.New("connection refused")) {
		t.Error("another failure is not a timeout")
	}
}
