package exercisecheck_test

import (
	"encoding/json"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/pkg/exercisecheck"
)

// The checks go on past a first failure, so each of them must stand input that another one refuses.
func TestCheckStandsBrokenDocuments(t *testing.T) {
	standsBroken(t, twoMachines(t))
	if !testing.Short() {
		standsBroken(t, exampleDocument(t)) // theory, linked variants, narrative and every answer kind
	}
}

func standsBroken(t *testing.T, document []byte) {
	t.Helper()
	var sound any
	require.NoError(t, json.Unmarshal(document, &sound))
	// Every value of the sound document in turn is replaced by each of these, or dropped.
	replacements := []any{nil, "", "x", 0.0, -1.0, []any{}, map[string]any{}}
	var walk func(node any, put func(any), drop func())
	try := func() {
		body, err := json.Marshal(sound)
		require.NoError(t, err)
		_, err = exercisecheck.Check(body)
		require.NoError(t, err, "%s", body)
	}
	walk = func(node any, put func(any), drop func()) {
		for _, replacement := range replacements {
			put(replacement)
			try()
		}
		if drop != nil {
			drop()
			try()
		}
		put(node)
		switch value := node.(type) {
		case map[string]any:
			for key, child := range value {
				walk(child, func(v any) { value[key] = v }, func() { delete(value, key) })
			}
		case []any:
			// A repeated item: duplicate names, keys, ids, ports.
			if len(value) > 0 {
				put(append(append([]any{}, value...), value...))
				try()
				put(value)
			}
			for i, child := range value {
				walk(child, func(v any) { value[i] = v }, nil)
			}
		}
	}
	walk(sound, func(v any) { sound = v }, nil)
}
