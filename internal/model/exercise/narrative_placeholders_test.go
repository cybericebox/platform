package exerciseModel

import (
	"encoding/json"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"
)

func TestNarrativeTakesPlaceholders(t *testing.T) {
	story := json.RawMessage(`{"root":{"type":"root","children":[{"type":"variable","varName":"server"}]}}`)
	server := Placeholder{Key: "server", Kind: PlaceholderIP, IPReference: "static", Octets1to3: "10.0.0", LastOctet: 1}

	require.NoError(t, Narrative{Story: story, Placeholders: []Placeholder{server}}.Validate())
	require.ErrorIs(t, Narrative{Story: story}.Validate(), ErrNarrativeInvalid.Err())
	require.ErrorIs(t, Narrative{Story: story, Placeholders: []Placeholder{server, server}}.Validate(), ErrNarrativeInvalid.Err())
	substitution := json.RawMessage(`{"root":{"type":"root","children":[{"type":"text","text":"{{task.flag}}"}]}}`)
	require.ErrorIs(t, Narrative{Story: substitution}.Validate(), ErrNarrativeInvalid.Err())
	require.Nil(t, Narrative{Placeholders: []Placeholder{server}, CoverFileID: &uuid.UUID{1}}.Normalize().Placeholders)
}
