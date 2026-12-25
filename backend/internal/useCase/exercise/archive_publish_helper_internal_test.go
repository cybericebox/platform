package exercise

import (
	"errors"
	"testing"

	"github.com/stretchr/testify/require"
)

// publishFailure imports the document and returns the failure of its publication that is want (nil: there is none).
// The import itself must accept the document: what is unfinished or wrong in the content is the publication's to say.
func publishFailure(t *testing.T, doc string, want error) error {
	t.Helper()
	parsed, err := parseDoc(t, doc)
	require.NoError(t, err)
	for failure := range parsed.Versions[0].PublishFailures() {
		if errors.Is(failure, want) {
			return failure
		}
	}
	return nil
}
