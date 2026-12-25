package exercise

import (
	"encoding/json"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	exerciseUseCase "github.com/cybericebox/platform/backend/internal/useCase/exercise"
)

// The response a catalog reader without the solution gets: the version as the use case strips it, as the handler
// writes it. Nothing in it says what is right.
func TestReaderResponseCarriesNoKey(t *testing.T) {
	id := func() uuid.UUID { return uuid.Must(uuid.NewV4()) }
	task := func(answer exerciseModel.AnswerCheck) exerciseModel.Task {
		return exerciseModel.Task{ID: id(), Name: "t", Check: exerciseModel.Check{Answer: &answer}}
	}
	view := exerciseUseCase.VersionView{Variants: []exerciseModel.Variant{{Tasks: []exerciseModel.Task{
		task(exerciseModel.AnswerCheck{Type: exerciseModel.AnswerTypeText, Accept: []string{"KEY-SPELLING"}, Pattern: "KEY-PATTERN"}),
		task(exerciseModel.AnswerCheck{Type: exerciseModel.AnswerTypeFlag, Values: []string{"ICE{KEY}"}}),
		task(exerciseModel.AnswerCheck{Type: exerciseModel.AnswerTypeMany, Options: []exerciseModel.AnswerOption{{ID: id(), Text: "a", Correct: true}, {ID: id(), Text: "b"}}}),
		task(exerciseModel.AnswerCheck{Type: exerciseModel.AnswerTypeMatch, Pairs: []exerciseModel.AnswerPair{{LeftID: id(), Left: "22", RightID: id(), Right: "SSH"}}, Distractors: []exerciseModel.AnswerItem{{ID: id(), Text: "FTP"}}}),
	}}}}

	body, err := json.Marshal(versionToResponse(exerciseUseCase.WithoutFlags(view)))
	require.NoError(t, err)
	for _, secret := range []string{"KEY-SPELLING", "KEY-PATTERN", "ICE{KEY}", `"Correct"`, `"Pairs"`, `"Distractors"`, `"Accept"`, `"Pattern"`, `"Values"`} {
		assert.NotContains(t, string(body), secret)
	}
	assert.Contains(t, string(body), `"Left"`)
	assert.Contains(t, string(body), `"Right"`)

	full, err := json.Marshal(versionToResponse(view))
	require.NoError(t, err)
	assert.Contains(t, string(full), `"Correct":true`, "the author still sees the solution")
}
