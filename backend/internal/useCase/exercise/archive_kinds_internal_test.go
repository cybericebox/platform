package exercise

import (
	"encoding/json"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
)

const kindsDoc = `{"schema":"cib-exercise/2.0","exercise":{"name":"Kinds of tasks"},"versions":[{"variants":[{"tasks":[
{"key":"intro","name":"Read first","kind":"theory","content":[{"type":"embed","provider":"youtube","video_id":"dQw4w9WgXcQ","title":"Talk"}]},
{"key":"spell","name":"Spell it","difficulty":"easy","check":{"answer":{"type":"text","accept":["ARP","Address Resolution Protocol"],"ignore_case":true}}},
{"key":"pick","name":"Pick one","difficulty":"easy","check":{"answer":{"type":"one","options":[{"text":"right","correct":true},{"text":"wrong"}]}}},
{"key":"join","name":"Match them","difficulty":"easy","check":{"answer":{"type":"match","pairs":[{"left":"22","right":"SSH"},{"left":"443","right":"HTTPS"}],"distractors":[{"text":"FTP"}]}}}
],"topology":{}}]}]}`

// A 2.0 document is read, written back as 2.0 and reads the same again; 1.0 cannot say what is new.
func TestArchive_TheorySchemaRoundTrip(t *testing.T) {
	first, err := parseDoc(t, kindsDoc)
	require.NoError(t, err)
	tasks := first.Versions[0].Variants[0].Tasks
	require.Len(t, tasks, 4)
	assert.Equal(t, exerciseModel.TaskKindTheory, tasks[0].Kind)
	assert.Equal(t, "dQw4w9WgXcQ", tasks[0].Content[0].VideoID)
	assert.Equal(t, []string{"ARP", "Address Resolution Protocol"}, tasks[1].Check.Answer.Accept)
	assert.True(t, tasks[2].Check.Answer.Options[0].Correct)
	assert.Equal(t, "FTP", tasks[3].Check.Answer.Distractors[0].Text)

	body, err := buildV2Document(first.Exercise, first.Versions, nil)
	require.NoError(t, err)
	var written struct {
		Schema string `json:"schema"`
	}
	require.NoError(t, json.Unmarshal(body, &written))
	assert.Equal(t, archiveSchemaTheory, written.Schema)
	again, err := parseDoc(t, string(body))
	require.NoError(t, err)
	for i, task := range again.Versions[0].Variants[0].Tasks {
		assert.Equal(t, tasks[i].Kind, task.Kind)
		assert.Equal(t, tasks[i].Content, task.Content)
		assert.Equal(t, tasks[i].Check.AnswerKey(), task.Check.AnswerKey())
	}
}

func TestArchive_10CannotSayWhat20Adds(t *testing.T) {
	_, err := parseDoc(t, `{"schema":"cib-exercise/1.0"`+kindsDoc[len(`{"schema":"cib-exercise/2.0"`):])
	require.ErrorIs(t, err, exerciseModel.ErrArchiveInvalid.Err())
}
