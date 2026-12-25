package exercisecheck_test

import (
	"encoding/json"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/pkg/exercisecheck"
)

// A node without an image cannot be published; the draft is still imported. Each such node is named, beside whatever
// else is wrong. Switches and gateways of the same document have no image and are fine.
func TestCheckReportsANodeWithoutAnImage(t *testing.T) {
	var document map[string]any
	require.NoError(t, json.Unmarshal(twoMachines(t), &document))
	variant := object(t, document, "versions", 0, "variants", 0)
	delete(object(t, variant, "topology", "devices", 0), "image")
	delete(object(t, variant, "topology", "devices", 3), "image")
	object(t, variant, "topology", "devices", 3, "interfaces", 0)["mac"] = "zz"
	changed, err := json.Marshal(document)
	require.NoError(t, err)

	missing := map[string]bool{}
	other := 0
	for _, problem := range check(t, changed) {
		assert.Equal(t, exercisecheck.StagePublish, problem.Stage)
		if problem.Context["reason"] != "image_missing" {
			other++
			continue
		}
		assert.Equal(t, 23506, problem.Code)
		assert.Equal(t, "image", problem.Field)
		assert.Equal(t, 1, problem.Variant)
		missing[problem.Device] = true
	}
	assert.Equal(t, map[string]bool{"web1": true, "web2": true}, missing)
	assert.Equal(t, 1, other)
}
