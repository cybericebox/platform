package event

import (
	"testing"

	"github.com/gofrs/uuid"

	eventAnalyticsUseCase "github.com/cybericebox/backend/internal/useCase/eventAnalytics"
)

func TestToRunPulseResponse_AnswerTextsOnlyWithTheRight(t *testing.T) {
	view := eventAnalyticsUseCase.RunPulseView{SameWrongAnswers: []eventAnalyticsUseCase.RunPulseWrongAnswer{{ChallengeID: uuid.Must(uuid.NewV7()), Name: "Task", Answer: "ICE{nope}", Teams: 3, Attempts: 4}}}
	if got := toRunPulseResponse(view, false, true); got.AnswersAllowed || len(got.SameWrongAnswers) != 0 {
		t.Fatalf("without the right: %+v", got)
	}
	if got := toRunPulseResponse(view, true, true); !got.AnswersAllowed || len(got.SameWrongAnswers) != 1 || got.SameWrongAnswers[0].Answer != "ICE{nope}" {
		t.Fatalf("with the right: %+v", got)
	}
}

func TestToRunPulseResponse_FailedStandsOnlyWithTheRightToReadStands(t *testing.T) {
	view := eventAnalyticsUseCase.RunPulseView{FailedStandsTotal: 2, FailedStands: []eventAnalyticsUseCase.RunPulseFailedStand{
		{TeamID: uuid.Must(uuid.NewV7()), TeamName: "Blue", ChallengeName: "Web", ReasonCode: eventAnalyticsUseCase.PulseReasonImageUnavailable, Device: "registry.local/web:1"}}}
	got := toRunPulseResponse(view, true, false)
	if got.StandsAllowed || len(got.FailedStands) != 0 || got.FailedStandsTotal != 2 {
		t.Fatalf("without the right to read stands: %+v", got)
	}
	got = toRunPulseResponse(view, false, true)
	if !got.StandsAllowed || len(got.FailedStands) != 1 || got.FailedStands[0].Device != "registry.local/web:1" || got.FailedStands[0].TeamName != "Blue" {
		t.Fatalf("with the right: %+v", got)
	}
}
