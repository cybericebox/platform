package event

import (
	"encoding/json"
	"testing"
	"time"

	eventUseCase "github.com/cybericebox/platform/backend/internal/useCase/event"
)

// The list of the attachments tells when the button of a big task was pressed, and null before.
func TestEventExerciseResponseCarriesOpenedAt(t *testing.T) {
	pressed := time.Date(2026, 12, 22, 10, 0, 0, 0, time.UTC)
	raw, err := json.Marshal(toEventExerciseResponse(eventUseCase.EventExerciseView{OpenedAt: &pressed}))
	if err != nil {
		t.Fatal(err)
	}
	var got map[string]any
	if err = json.Unmarshal(raw, &got); err != nil {
		t.Fatal(err)
	}
	if got["OpenedAt"] != "2026-12-22T10:00:00Z" {
		t.Fatalf("OpenedAt = %v", got["OpenedAt"])
	}
	raw, _ = json.Marshal(toEventExerciseResponse(eventUseCase.EventExerciseView{}))
	got = map[string]any{}
	_ = json.Unmarshal(raw, &got)
	if value, present := got["OpenedAt"]; !present || value != nil {
		t.Fatalf("an unpressed button is null, not missing: %v present=%v", value, present)
	}
}
