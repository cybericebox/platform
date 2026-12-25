package event

import (
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/gofrs/uuid"

	eventAnalyticsUseCase "github.com/cybericebox/platform/backend/internal/useCase/eventAnalytics"
)

func TestToRunPulseResponse_AnswerTextsOnlyWithTheRight(t *testing.T) {
	view := eventAnalyticsUseCase.RunPulseView{SameWrongAnswers: []eventAnalyticsUseCase.RunPulseWrongAnswer{{ChallengeID: uuid.Must(uuid.NewV7()), Name: "Task", Answer: "ICE{nope}", Teams: 3, Attempts: 4}}}
	if got := toRunPulseResponse(view, false, true, true); got.AnswersAllowed || len(got.SameWrongAnswers) != 0 {
		t.Fatalf("without the right: %+v", got)
	}
	if got := toRunPulseResponse(view, true, true, true); !got.AnswersAllowed || len(got.SameWrongAnswers) != 1 || got.SameWrongAnswers[0].Answer != "ICE{nope}" {
		t.Fatalf("with the right: %+v", got)
	}
}

func TestToRunPulseResponse_FailedStandsOnlyWithTheRightToReadStands(t *testing.T) {
	view := eventAnalyticsUseCase.RunPulseView{FailedStandsTotal: 2, FailedStands: []eventAnalyticsUseCase.RunPulseFailedStand{
		{TeamID: uuid.Must(uuid.NewV7()), TeamName: "Blue", ChallengeName: "Web", ReasonCode: eventAnalyticsUseCase.PulseReasonImageUnavailable, Device: "registry.local/web:1"}}}
	got := toRunPulseResponse(view, true, false, true)
	if got.StandsAllowed || len(got.FailedStands) != 0 || got.FailedStandsTotal != 2 {
		t.Fatalf("without the right to read stands: %+v", got)
	}
	got = toRunPulseResponse(view, false, true, true)
	if !got.StandsAllowed || len(got.FailedStands) != 1 || got.FailedStands[0].Device != "registry.local/web:1" || got.FailedStands[0].TeamName != "Blue" {
		t.Fatalf("with the right: %+v", got)
	}
}

func TestToRunPulseResponse_WaitingChecksOnlyForWhoDecides(t *testing.T) {
	since := time.Date(2026, 12, 20, 10, 0, 0, 0, time.UTC)
	form := uuid.Must(uuid.NewV7())
	view := eventAnalyticsUseCase.RunPulseView{WaitingChecks: eventAnalyticsUseCase.RunPulseWaitingChecks{Count: 4, OldestSince: &since,
		Forms: []eventAnalyticsUseCase.RunPulseWaitingForm{{FormID: form, Title: "Proof", Count: 4, Since: since}}}}

	without, err := json.Marshal(toRunPulseResponse(view, true, true, false))
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(without), "WaitingChecks") {
		t.Fatalf("a caller who may not decide gets the field (absent, not zero): %s", without)
	}

	got := toRunPulseResponse(view, true, true, true)
	if got.WaitingChecks == nil || got.WaitingChecks.Count != 4 || len(got.WaitingChecks.Forms) != 1 ||
		got.WaitingChecks.Forms[0].FormID != form || got.WaitingChecks.Forms[0].Title != "Proof" || got.WaitingChecks.Forms[0].Count != 4 {
		t.Fatalf("who decides: %+v", got.WaitingChecks)
	}
	// nothing waits: the field is there for who decides, with an empty list (never null)
	empty, _ := json.Marshal(toRunPulseResponse(eventAnalyticsUseCase.RunPulseView{}, true, true, true))
	if !strings.Contains(string(empty), `"Forms":[]`) {
		t.Fatalf("empty list: %s", empty)
	}
}
