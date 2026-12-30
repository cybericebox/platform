package eventself

import (
	"encoding/json"
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	eventUseCase "github.com/cybericebox/platform/backend/internal/useCase/event"
)

// The end of the running part is sent only when the countdown setting lets the participant see it: hidden, the field
// is not there at all.
func TestBoardSendsTheEndOfTheRunningPartOnlyWhenShown(t *testing.T) {
	end := time.Date(2026, 3, 1, 12, 0, 0, 0, time.UTC)
	for _, ends := range []*time.Time{nil, &end} {
		raw, err := json.Marshal(toOwnBoardResponse(eventUseCase.OwnBoardView{CurrentStage: &eventUseCase.CurrentStageView{Name: "Part 1", EndsAt: ends}}).CurrentStage)
		require.NoError(t, err)
		var fields map[string]any
		require.NoError(t, json.Unmarshal(raw, &fields))
		_, sent := fields["EndsAt"]
		require.Equal(t, ends != nil, sent)
	}
}
