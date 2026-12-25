package event

import (
	"encoding/json"
	"strings"
	"testing"
	"time"

	eventUseCase "github.com/cybericebox/platform/backend/internal/useCase/event"
)

func TestWithoutWaitingChecks_FieldsAreAbsentNotZero(t *testing.T) {
	since := time.Date(2026, 12, 20, 10, 0, 0, 0, time.UTC)
	forms := []eventUseCase.EventFormView{{Title: "Proof", WaitingChecks: 3, WaitingSince: &since}}
	with, _ := json.Marshal(forms)
	if !strings.Contains(string(with), "WaitingChecks") || !strings.Contains(string(with), "WaitingSince") {
		t.Fatalf("the list for who decides: %s", with)
	}
	without, _ := json.Marshal(withoutWaitingChecks(forms))
	if strings.Contains(string(without), "WaitingChecks") || strings.Contains(string(without), "WaitingSince") {
		t.Fatalf("the list for anybody else: %s", without)
	}
}
