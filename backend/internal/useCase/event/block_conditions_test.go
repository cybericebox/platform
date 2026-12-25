package event

import (
	"testing"
	"time"

	eventContentModel "github.com/cybericebox/platform/backend/internal/model/eventContent"
)

func TestBlockConditionsAreCheckedOnTheServer(t *testing.T) {
	finishAt := time.Date(2026, 9, 1, 18, 0, 0, 0, time.UTC)
	afterFinish := eventContentModel.Block{Visibility: []eventContentModel.VisibilityCondition{{Variable: "event.isFinished", Operator: "equals", Value: true}}}
	if blockConditionsHold(afterFinish, map[string]any{"event.isFinished": false}) {
		t.Fatal("a block shown after the finish must not open before it")
	}
	if !blockConditionsHold(afterFinish, map[string]any{"event.isFinished": true}) {
		t.Fatal("the block opens after the finish")
	}
	if blockConditionsHold(afterFinish, map[string]any{}) {
		t.Fatal("a value the event does not have fails the rule")
	}
	byDate := eventContentModel.Block{Visibility: []eventContentModel.VisibilityCondition{{Variable: "event.effectiveFinishAt", Operator: "before", Value: "2026-09-02T00:00:00Z"}}}
	if !blockConditionsHold(byDate, map[string]any{"event.effectiveFinishAt": finishAt}) || blockConditionsHold(byDate, map[string]any{"event.effectiveFinishAt": nil}) {
		t.Fatal("a date rule compares the moments; no date fails it")
	}
	count := eventContentModel.Block{Visibility: []eventContentModel.VisibilityCondition{{Variable: "event.teamCount", Operator: "greater_than", Value: float64(3)}}}
	if !blockConditionsHold(count, map[string]any{"event.teamCount": int64(4)}) || blockConditionsHold(count, map[string]any{"event.teamCount": int64(3)}) {
		t.Fatal("a number rule compares numbers")
	}
	if !blockConditionsHold(eventContentModel.Block{}, nil) {
		t.Fatal("a block without rules is always shown")
	}
}
