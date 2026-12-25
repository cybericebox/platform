package event

import (
	"testing"

	"github.com/gofrs/uuid"

	eventChallengeModel "github.com/cybericebox/platform/backend/internal/model/eventChallenge"
)

func TestCorrectionEntryHidesTheAcceptedAnswerFromWhoMayNotReadAnswers(t *testing.T) {
	entry := eventChallengeModel.Correction{ID: uuid.Must(uuid.NewV7()), Kind: eventChallengeModel.CorrectionAnswerAdded, Answer: "ICE{secret}", Reason: "why", Standing: true}
	if got := toCorrectionEntryResponse(entry, false); got.Answer != nil || got.Reason != "why" || !got.Standing {
		t.Fatalf("an observer's entry = %+v, want no answer and the rest", got)
	}
	if got := toCorrectionEntryResponse(entry, true); got.Answer == nil || *got.Answer != "ICE{secret}" {
		t.Fatalf("a manager's entry = %+v, want the answer", got)
	}
}
