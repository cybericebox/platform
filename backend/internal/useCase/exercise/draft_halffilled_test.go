package exercise_test

import (
	"testing"

	"github.com/stretchr/testify/require"

	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	exercise "github.com/cybericebox/platform/backend/internal/useCase/exercise"
)

// An author keeps what is typed: options without text or a right one, a half-written pattern and a block without a file
// are saved, and only publishing asks for them.
func TestSaveDraft_KeepsHalfFilledAnswersAndBlocks(t *testing.T) {
	s := newLinkedSave(t, nil)
	variant := saveVariant(saveBaseID, "t", "", "", "")
	variant.Tasks[0].Check = exerciseModel.Check{Answer: &exerciseModel.AnswerCheck{
		Type: exerciseModel.AnswerTypeOne, Options: []exerciseModel.AnswerOption{{Text: "typed"}, {}},
	}}
	reading := exerciseModel.Task{Name: "read", Kind: exerciseModel.TaskKindTheory, Content: []exerciseModel.ContentBlock{
		{Type: exerciseModel.ContentImage}, {Type: exerciseModel.ContentEmbed},
	}}
	pattern := exerciseModel.Task{Name: "short", Check: exerciseModel.Check{Answer: &exerciseModel.AnswerCheck{
		Type: exerciseModel.AnswerTypeText, Pattern: "(half", Accept: []string{""},
	}}}
	variant.Tasks = append(variant.Tasks, reading, pattern)

	s.save(t, exercise.SaveDraftInput{Variants: []exerciseModel.Variant{variant}})
	require.True(t, s.called)
}
