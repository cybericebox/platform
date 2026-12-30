package assistant_test

import (
	"testing"

	cbchat "github.com/cybericebox/cyber-brain-api/chat"
	"github.com/stretchr/testify/require"
)

// A chat that cannot answer because nobody set the models says so with its code: the page has its own words for it.
func TestV2ChatPassesTheCodeOfAFailure(t *testing.T) {
	r := newV2Rig(t)
	id := r.open(t, "{}")
	_, err := r.brain.Emit(id, cbchat.TypeError, cbchat.Failure{Message: "no inference is configured", Code: cbchat.FailureInferenceNotSet})
	require.NoError(t, err)
	frames, err := r.frames(t, id, "0", 2)
	require.NoError(t, err)
	require.Contains(t, frames[1], `"code":"inference_not_set"`)
}
