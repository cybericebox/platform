package event

import (
	"testing"

	"github.com/gofrs/uuid"

	eventChallengeModel "github.com/cybericebox/platform/backend/internal/model/eventChallenge"
)

func TestOnlyTheQuestionOfAnAttemptPageTakesARefusalAsNothingToShow(t *testing.T) {
	if !isAttemptProbe(questionCorrectionRequest{Kind: "answer", AttemptID: uuid.Must(uuid.NewV7())}) {
		t.Fatal("the question about one attempt is a probe")
	}
	for _, req := range []questionCorrectionRequest{{Kind: "answer", Answer: "typed"}, {Kind: "withdraw"}} {
		if isAttemptProbe(req) {
			t.Fatalf("%q from the correction window is not a probe", req.Kind)
		}
	}
	if !nothingToAccept(eventChallengeModel.ErrCorrectionNotApplicable.Err()) || !nothingToAccept(eventChallengeModel.ErrCorrectionAnswerInvalid.Err()) {
		t.Fatal("an accepted answer and a choice question are nothing to accept")
	}
	if nothingToAccept(eventChallengeModel.ErrCorrectionChanged.Err()) {
		t.Fatal("any other refusal stays an error")
	}
}

func TestCorrectionEntryHidesTheAcceptedAnswerFromWhoMayNotReadAnswers(t *testing.T) {
	entry := eventChallengeModel.Correction{ID: uuid.Must(uuid.NewV7()), Kind: eventChallengeModel.CorrectionAnswerAdded, Answer: "ICE{secret}", Reason: "why", Standing: true}
	if got := toCorrectionEntryResponse(entry, false); got.Answer != nil || got.Reason != "why" || !got.Standing {
		t.Fatalf("an observer's entry = %+v, want no answer and the rest", got)
	}
	if got := toCorrectionEntryResponse(entry, true); got.Answer == nil || *got.Answer != "ICE{secret}" {
		t.Fatalf("a manager's entry = %+v, want the answer", got)
	}
}
