package exercise

import (
	"encoding/json"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
)

// The reading of a task carries what a participant reads and nothing of the solution.
func TestTaskReadingCarriesNoSolution(t *testing.T) {
	task := exerciseModel.Task{ID: uuid.Must(uuid.NewV7()), Name: "Web", Difficulty: "easy",
		Description: json.RawMessage(`{"root":{}}`),
		Check:       exerciseModel.FlagCheck("ICE{secret-value}"),
		Hints:       []exerciseModel.Hint{{ID: uuid.Must(uuid.NewV7()), Text: "secret-hint"}},
		Attachments: []exerciseModel.AttachmentRef{{FileID: uuid.Must(uuid.NewV7()), Name: "dump.pcap"}},
	}

	raw, err := json.Marshal(toTaskReading(task))

	require.NoError(t, err)
	assert.Contains(t, string(raw), "dump.pcap")
	assert.NotContains(t, string(raw), "secret-value")
	assert.NotContains(t, string(raw), "secret-hint")
}
