package assistant_test

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"strings"
	"testing"

	cbclient "github.com/cybericebox/cyber-brain-api/client"
	brainv2 "github.com/cybericebox/cyber-brain-api/gen/cybericebox/brain/v2"
	"github.com/rs/zerolog"
	"github.com/rs/zerolog/log"
	"github.com/stretchr/testify/require"

	assistantModel "github.com/cybericebox/platform/backend/internal/model/assistant"
	"github.com/cybericebox/platform/backend/internal/useCase/assistant"
)

func publicContext(err error) map[string]any {
	var shown interface{ PublicContext() map[string]any }
	if errors.As(err, &shown) {
		return shown.PublicContext()
	}
	return nil
}

func TestInferenceIsPassedThroughAndTheKeyIsKeptNowhere(t *testing.T) {
	r := newV2Rig(t)
	ctx := context.Background()
	var logs bytes.Buffer
	before := log.Logger
	log.Logger = zerolog.New(&logs).Level(zerolog.TraceLevel)
	t.Cleanup(func() { log.Logger = before })
	const secret = "sk-very-secret-value"
	key := cbclient.AccessKey(secret)
	text := func(v string) *string { return &v }
	in := assistant.InferenceInput{Protocol: text("anthropic"), BaseURL: text(" https://models.example.org "), AccessKey: &key, Model: text("big"), RoleModels: map[string]string{"machines": "small"}}

	now, err := r.uc.Inference(ctx)
	require.NoError(t, err)
	require.True(t, now.Supported)
	require.Equal(t, assistant.InferenceDefault, now.Source)

	set, err := r.uc.SetInference(ctx, in, now.Revision)
	require.NoError(t, err)
	require.Equal(t, assistant.InferenceCustom, set.Source)
	require.Equal(t, "https://models.example.org", set.BaseURL)
	require.True(t, set.KeySet)
	require.Equal(t, secret, r.brain.InferenceKey(), "the brain keeps the key")

	_, err = r.uc.SetInference(ctx, in, now.Revision)
	require.ErrorIs(t, err, assistantModel.ErrBrainInferenceChanged.Err())

	// A new address without the key again is refused at the key's field, and every other refusal at its own.
	_, moved := r.uc.SetInference(ctx, assistant.InferenceInput{BaseURL: text("https://other.example.org")}, set.Revision)
	require.ErrorIs(t, moved, assistantModel.ErrBrainInference.Err())
	require.Contains(t, fmt.Sprintf("%+v", publicContext(moved)), "AccessKey")
	_, plain := r.uc.SetInference(ctx, assistant.InferenceInput{BaseURL: text("http://models.example.org"), AccessKey: &key}, set.Revision)
	require.ErrorIs(t, plain, assistantModel.ErrBrainInference.Err())

	r.brain.SetInferenceCheck(map[string]brainv2.InferenceProblem{"small": brainv2.InferenceProblem_INFERENCE_PROBLEM_MODEL_UNKNOWN}, "big", "bigger")
	check, err := r.uc.CheckInference(ctx, assistant.InferenceInput{})
	require.NoError(t, err)
	require.Equal(t, []assistant.ModelCheck{{Model: "big"}, {Model: "small", Problem: "model_unknown"}}, check.Checks)
	require.Equal(t, []string{"big", "bigger"}, check.Offered)

	reset, err := r.uc.ResetInference(ctx, "")
	require.NoError(t, err)
	require.Equal(t, assistant.InferenceDefault, reset.Source)
	require.Empty(t, r.brain.InferenceKey())

	// Nothing printed, logged, returned or stored by the platform holds the key.
	conn, _, err := r.store.Current(ctx)
	require.NoError(t, err)
	everything := fmt.Sprintf("%v %+v %#v %v %v %v %v %+v", in, in, in.AccessKey, moved, plain, now, set, conn) + logs.String() + strings.Join(in.Fields(), ",")
	require.NotContains(t, everything, secret)
	require.Equal(t, []string{"AccessKey", "BaseURL", "Model", "Protocol", "RoleModels"}, in.Fields())
}
