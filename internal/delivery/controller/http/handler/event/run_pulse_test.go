package event

import (
	"testing"

	"github.com/gofrs/uuid"

	eventAnalyticsUseCase "github.com/cybericebox/backend/internal/useCase/eventAnalytics"
)

func TestToRunPulseResponse_AnswerTextsOnlyWithTheRight(t *testing.T) {
	view := eventAnalyticsUseCase.RunPulseView{SameWrongAnswers: []eventAnalyticsUseCase.RunPulseWrongAnswer{{ChallengeID: uuid.Must(uuid.NewV7()), Name: "Task", Answer: "ICE{nope}", Teams: 3, Attempts: 4}}}
	if got := toRunPulseResponse(view, false); got.AnswersAllowed || len(got.SameWrongAnswers) != 0 {
		t.Fatalf("without the right: %+v", got)
	}
	if got := toRunPulseResponse(view, true); !got.AnswersAllowed || len(got.SameWrongAnswers) != 1 || got.SameWrongAnswers[0].Answer != "ICE{nope}" {
		t.Fatalf("with the right: %+v", got)
	}
}
