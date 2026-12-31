package assistant_test

import (
	"context"
	"testing"
	"time"

	cbclient "github.com/cybericebox/cyber-brain-api/client"
	brainv2 "github.com/cybericebox/cyber-brain-api/gen/cybericebox/brain/v2"
	"github.com/stretchr/testify/require"
	"google.golang.org/protobuf/types/known/timestamppb"

	assistantModel "github.com/cybericebox/platform/backend/internal/model/assistant"
	"github.com/cybericebox/platform/backend/internal/useCase/assistant"
)

type memModelUsage struct {
	mark  assistantModel.ModelUsageMark
	found bool
	sums  map[assistantModel.ModelUsageKey]assistantModel.ModelUsage
	gaps  []time.Time
}

func (m *memModelUsage) Mark(context.Context) (assistantModel.ModelUsageMark, bool, error) {
	return m.mark, m.found, nil
}

func (m *memModelUsage) Add(_ context.Context, from, next assistantModel.ModelUsageMark, batch assistantModel.ModelUsageBatch) error {
	if m.found && (from.Source != m.mark.Source || from.Mark != m.mark.Mark) {
		return nil
	}
	m.mark, m.found = next, true
	if m.sums == nil {
		m.sums = map[assistantModel.ModelUsageKey]assistantModel.ModelUsage{}
	}
	for key, add := range batch.Usage {
		sum := m.sums[key]
		sum.Calls += add.Calls
		sum.FailedCalls += add.FailedCalls
		sum.CallsWithoutTokens += add.CallsWithoutTokens
		sum.InputTokens += add.InputTokens
		sum.CachedInputTokens += add.CachedInputTokens
		sum.OutputTokens += add.OutputTokens
		sum.Cost += add.Cost
		sum.CostedCalls += add.CostedCalls
		sum.UnpricedInputTokens += add.UnpricedInputTokens
		sum.UnpricedCachedInputTokens += add.UnpricedCachedInputTokens
		sum.UnpricedOutputTokens += add.UnpricedOutputTokens
		m.sums[key] = sum
	}
	m.gaps = append(m.gaps, batch.Gaps...)
	return nil
}

func (m *memModelUsage) Sum(context.Context, time.Time, time.Time) ([]assistantModel.ModelUsageRow, bool, error) {
	out := []assistantModel.ModelUsageRow{}
	for key, sum := range m.sums {
		out = append(out, assistantModel.ModelUsageRow{Endpoint: key.Endpoint, RoleKey: key.RoleKey, Model: key.Model, ModelUsage: sum})
	}
	return out, len(m.gaps) > 0, nil
}

// The calls of the models are added up once by day, server, role and model; the tokens of calls without a cost are kept
// apart, and lost events mark their day.
func TestTheUseOfTheModelsIsSummedOnce(t *testing.T) {
	r := newV2Rig(t)
	ctx := context.Background()
	text := func(v string) *string { return &v }
	key, roleKey := cbclient.AccessKey("sk-main"), cbclient.AccessKey("sk-role")
	set, err := r.uc.SetInference(ctx, assistant.InferenceInput{Protocol: text("openai"), BaseURL: text("https://main.example.org"),
		AccessKey: &key, Model: text("big")}, "")
	require.NoError(t, err)
	r.brain.SetRoles([]*brainv2.Role{{Key: "first"}})
	_, err = r.uc.SetInferenceRole(ctx, "first", assistant.RoleInput{Protocol: "openai", BaseURL: "https://small.example.org", AccessKey: &roleKey, Model: "small"}, set.Revision)
	require.NoError(t, err)

	at := time.Date(2026, 9, 29, 13, 0, 0, 0, time.UTC)
	call := func(role, model string, in, cached, out int64, cost *float64, outcome brainv2.Outcome) *brainv2.CreationEvent {
		return &brainv2.CreationEvent{ChatId: "chat", At: timestamppb.New(at), Event: &brainv2.CreationEvent_ModelCall{ModelCall: &brainv2.ModelCall{
			Role: role, Model: model, InputTokens: &in, CachedInputTokens: &cached, OutputTokens: &out, Cost: cost, Outcome: outcome}}}
	}
	cost := 0.5
	r.brain.AddCreationEvents(
		call("", "big", 100, 40, 10, &cost, brainv2.Outcome_OUTCOME_OK),
		call("", "big", 50, 0, 5, nil, brainv2.Outcome_OUTCOME_FAILED),
		call("first", "small", 7, 0, 3, nil, brainv2.Outcome_OUTCOME_OK),
		&brainv2.CreationEvent{At: timestamppb.New(at), Event: &brainv2.CreationEvent_EventsLost{EventsLost: &brainv2.EventsLost{}}},
	)
	require.NoError(t, r.uc.PullModelUsage(ctx))
	require.NoError(t, r.uc.PullModelUsage(ctx), "the same events again add nothing")

	day := time.Date(2026, 9, 29, 0, 0, 0, 0, time.UTC)
	require.Equal(t, map[assistantModel.ModelUsageKey]assistantModel.ModelUsage{
		{Day: day, Endpoint: "https://main.example.org", Model: "big"}: {Calls: 2, FailedCalls: 1, InputTokens: 150, CachedInputTokens: 40,
			OutputTokens: 15, Cost: 0.5, CostedCalls: 1, UnpricedInputTokens: 50, UnpricedOutputTokens: 5},
		{Day: day, Endpoint: "https://small.example.org", RoleKey: "first", Model: "small"}: {Calls: 1, InputTokens: 7, OutputTokens: 3,
			UnpricedInputTokens: 7, UnpricedOutputTokens: 3},
	}, r.modelUsage.sums)

	view, err := r.uc.Usage(ctx, nil, nil)
	require.NoError(t, err)
	require.NotNil(t, view.Models)
	require.True(t, view.Models.Incomplete)
	require.Len(t, view.Models.Rows, 2)
}

// The counts of the chats reach the page: the store given to the assistant is the one it reads.
func TestUsageReadsTheStoreItWasGiven(t *testing.T) {
	uc := assistant.New(assistant.Dependencies{Usage: fixedUsage{}})
	view, err := uc.Usage(context.Background(), nil, nil)
	require.NoError(t, err)
	require.EqualValues(t, 7, view.NewChats)
	require.Nil(t, view.Models)
}

type fixedUsage struct{}

func (fixedUsage) Usage(context.Context, time.Time, time.Time) (assistantModel.Usage, error) {
	return assistantModel.Usage{NewChats: 7}, nil
}
