package exercise

import (
	"encoding/json"
	"errors"
	"os"
	"testing"

	"github.com/stretchr/testify/require"

	appErr "github.com/cybericebox/platform/backend/pkg/err"
	"github.com/cybericebox/platform/backend/pkg/exercisecheck"
)

// Whatever the preview of an import says about the document, pkg/exercisecheck says too: the two run the same checks, and
// this holds them together. Every value of a document with two variants is broken in turn.
func TestExerciseCheckCoversTheImportPreview(t *testing.T) {
	body, err := os.ReadFile("../../../pkg/exercisecheck/testdata/two-machines.json")
	require.NoError(t, err)
	var sound map[string]any
	require.NoError(t, json.Unmarshal(body, &sound))
	version := sound["versions"].([]any)[0].(map[string]any)
	var second any
	require.NoError(t, json.Unmarshal(mustMarshal(t, version["variants"].([]any)[0]), &second))
	version["variants"] = append(version["variants"].([]any), second)

	uc := &ExerciseUseCase{}
	compared := 0
	compare := func() {
		document := mustMarshal(t, sound)
		read, err := parseTaskFolder(map[string][]byte{"exercise.json": document}, map[string]*archiveImageFile{
			"images/task_1.tar": {Name: "images/task_1.tar"}, "images/task_2.tar": {Name: "images/task_2.tar"},
		})
		if err == nil {
			read.keepOneVersionAsDraft()
		}
		if err != nil || uc.validateImportContent(t.Context(), &read, false) != nil {
			return // refused: the agreement of the structure stage is tested on its own
		}
		problems, err := exercisecheck.Check(document)
		require.NoError(t, err)
		found := map[int]bool{}
		for _, problem := range problems {
			found[problem.Code] = true
		}
		documentFailures(read.Versions[0], func(failure error, _ int) {
			var coded appErr.Error
			require.True(t, errors.As(failure, &coded))
			compared++
			require.True(t, found[coded.StatusCode().FullCode()], "preview: %v; check: %+v; document: %s", failure, problems, document)
		})
	}
	var walk func(node any, put func(any))
	walk = func(node any, put func(any)) {
		for _, replacement := range []any{nil, "", "x", 0.0, []any{}, map[string]any{}} {
			put(replacement)
			compare()
		}
		put(node)
		switch value := node.(type) {
		case map[string]any:
			for key, child := range value {
				walk(child, func(v any) { value[key] = v })
				delete(value, key)
				compare()
				value[key] = child
			}
		case []any:
			for i, child := range value {
				walk(child, func(v any) { value[i] = v })
			}
		}
	}
	walk(sound["versions"], func(v any) { sound["versions"] = v })
	require.NotZero(t, compared)
}

func mustMarshal(t *testing.T, value any) []byte {
	t.Helper()
	out, err := json.Marshal(value)
	require.NoError(t, err)
	return out
}
