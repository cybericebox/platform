package exercise

import (
	"testing"

	"github.com/stretchr/testify/require"

	exerciseModel "github.com/cybericebox/backend/internal/model/exercise"
)

// The keys of placeholders are each catalog's own, so a story that names the same values is the same story.
func TestSameStoryIgnoresPlaceholderKeys(t *testing.T) {
	narrative := func(key string, octet int) exerciseModel.Narrative {
		return exerciseModel.Narrative{
			Story:        []byte(`{"root":{"children":[{"type":"variable","varName":"` + key + `"}]}}`),
			Placeholders: []exerciseModel.Placeholder{{Key: key, Kind: exerciseModel.PlaceholderIP, IPReference: "static", LastOctet: octet}},
		}
	}
	require.True(t, sameStory(narrative("a", 1), narrative("b", 1)))
	require.False(t, sameStory(narrative("a", 1), narrative("b", 2)))
}
