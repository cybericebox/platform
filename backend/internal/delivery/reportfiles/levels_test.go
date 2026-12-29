package reportfiles

import (
	"encoding/json"
	"os"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/model/usertext"
)

// The files name the difficulty levels as the sites do.
func TestLevelsAreNamedAsOnTheSites(t *testing.T) {
	raw, err := os.ReadFile("../../../../ui/messages/uk.json")
	require.NoError(t, err)
	messages := map[string]string{}
	require.NoError(t, json.Unmarshal(raw, &messages))
	for _, level := range levels {
		require.Equal(t, messages["ui.difficulty.task."+level], usertext.ReportLevels[level], level)
	}
}
