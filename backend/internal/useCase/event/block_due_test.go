package event

import (
	"encoding/json"
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	eventContentModel "github.com/cybericebox/platform/backend/internal/model/eventContent"
)

// Every rule that can become true as time goes on is kept by the server, one case per variable.
func TestEveryMovingRuleHoldsItsBlockBack(t *testing.T) {
	now := time.Date(2026, 12, 24, 12, 0, 0, 0, time.UTC)
	rules := map[string]eventContentModel.VisibilityCondition{}
	for name := range clockVariables {
		if name == "event.phase" {
			rules[name] = eventContentModel.VisibilityCondition{Variable: name, Operator: "equals", Value: "started"}
		} else {
			rules[name] = eventContentModel.VisibilityCondition{Variable: name, Operator: "equals", Value: true}
		}
	}
	for name, format := range eventContentModel.EventContentVariables {
		if format == eventContentModel.VariableFormatDateTime {
			rules[name] = eventContentModel.VisibilityCondition{Variable: name, Operator: "before", Value: "2027-01-01T00:00:00Z"}
		}
	}
	for name, rule := range rules {
		block := eventContentModel.Block{Visibility: []eventContentModel.VisibilityCondition{rule}}
		require.False(t, blockDue(block, map[string]any{name: nil}, now), name)
	}
	// A counter is not moved by time: the site follows it.
	count := eventContentModel.Block{Visibility: []eventContentModel.VisibilityCondition{{Variable: "event.teamCount", Operator: "greater_than", Value: float64(3)}}}
	require.True(t, blockDue(count, map[string]any{"event.teamCount": int64(1)}, now))
}

// A countdown set to appear at a moment leaves only its place until then, and is sent as one that is simply shown.
func TestCountdownSetToAppearLaterIsHeldBack(t *testing.T) {
	now := time.Date(2026, 12, 24, 12, 0, 0, 0, time.UTC)
	at := now.Add(time.Hour)
	for name, block := range map[string]eventContentModel.Block{
		"own date":   {ID: "c", Type: eventContentModel.BlockCountdown, Label: "SECRET", ShowFromSource: "custom", ShowFromDate: at.Format(time.RFC3339)},
		"event date": {ID: "c", Type: eventContentModel.BlockCountdown, Label: "SECRET", ShowFromSource: "event", ShowFromVariable: "event.startAt"},
	} {
		document := eventContentModel.Document{Blocks: []eventContentModel.Block{block}}
		values := func(time.Time) map[string]any { return map[string]any{"event.startAt": at} }

		before := dueDocument(document, nil, now, values)
		sent, err := json.Marshal(before.Document)
		require.NoError(t, err)
		require.JSONEq(t, `{"blocks":[{"id":"c","type":"pending","showAt":"2026-12-24T13:00:00Z"}]}`, string(sent), name)
		require.True(t, before.Held, name)
		require.True(t, before.NextChangeAt.Equal(at), name)

		after := dueDocument(document, nil, at, values)
		require.Equal(t, "SECRET", after.Document.Blocks[0].Label, name)
		require.Empty(t, after.Document.Blocks[0].ShowFromSource+after.Document.Blocks[0].ShowFromVariable+after.Document.Blocks[0].ShowFromDate, name)
		require.Nil(t, after.NextChangeAt, name)
	}
}
