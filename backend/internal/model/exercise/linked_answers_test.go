package exerciseModel

import (
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"
)

func TestSyncLinkedVariants_ListedAnswers(t *testing.T) {
	version := func(base, own AnswerCheck) ExerciseVersion {
		id := uuid.Must(uuid.NewV7())
		return ExerciseVersion{Variants: []Variant{
			{ID: id, Tasks: []Task{{Name: "task", Check: Check{Answer: &base}}}},
			{ID: uuid.Must(uuid.NewV7()), LinkedTo: uuid.NullUUID{UUID: id, Valid: true}, Tasks: []Task{{Check: Check{Answer: &own}}}},
		}}
	}
	synced := func(t *testing.T, v *ExerciseVersion) AnswerCheck {
		t.Helper()
		require.NoError(t, v.SyncLinkedVariants())
		return *v.Variants[1].Tasks[0].Check.Answer
	}
	spelled := AnswerCheck{Type: AnswerTypeText, Accept: []string{"a"}, IgnoreCase: true}

	t.Run("inherited lists follow the base, also after an earlier sync", func(t *testing.T) {
		v := version(spelled, AnswerCheck{Type: AnswerTypeText})
		require.Equal(t, []string{"a"}, synced(t, &v).Accept)
		v.Variants[0].Tasks[0].Check.Answer.Accept = []string{"b"}
		answer := synced(t, &v)
		require.Equal(t, []string{"b"}, answer.Accept)
		require.True(t, answer.Inherited)
		require.True(t, answer.IgnoreCase, "the settings are the base's")
	})
	t.Run("own values replace the base's spellings", func(t *testing.T) {
		v := version(spelled, AnswerCheck{Type: AnswerTypeText, Values: []string{"own"}})
		answer := synced(t, &v)
		require.Equal(t, []string{"own"}, answer.Values)
		require.Empty(t, answer.Accept)
		require.False(t, answer.Inherited)
	})
	t.Run("values are never inherited", func(t *testing.T) {
		v := version(AnswerCheck{Type: AnswerTypeText, Values: []string{"a"}}, AnswerCheck{Type: AnswerTypeText})
		answer := synced(t, &v)
		require.Empty(t, answer.Values)
		require.False(t, answer.Inherited)
	})
	t.Run("a variant that loses its link keeps the lists as its own", func(t *testing.T) {
		v := version(spelled, AnswerCheck{Type: AnswerTypeText})
		synced(t, &v)
		v.Variants[1].LinkedTo = uuid.NullUUID{}
		answer := synced(t, &v)
		require.Equal(t, []string{"a"}, answer.Accept)
		require.False(t, answer.Inherited)
	})
	t.Run("own lists are held to the limits", func(t *testing.T) {
		v := version(spelled, AnswerCheck{Type: AnswerTypeText, Accept: []string{" "}})
		synced(t, &v)
		require.ErrorIs(t, v.ValidateLinkedAnswers(), ErrAnswerInvalid.Err())
		v = version(spelled, AnswerCheck{Type: AnswerTypeText, Values: []string{"x"}, Pattern: "y"})
		synced(t, &v)
		require.ErrorIs(t, v.ValidateLinkedAnswers(), ErrAnswerInvalid.Err())
	})
}
