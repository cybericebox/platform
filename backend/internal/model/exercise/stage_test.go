package exerciseModel_test

import (
	"errors"
	"testing"

	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
)

func TestSteps(t *testing.T) {
	t.Parallel()
	steps := func(change func(tasks []exerciseModel.Task)) error {
		v := validVariant()
		first := v.Tasks[0]
		first.Key, first.Requires = "a", nil
		second, third := first, first
		second.Key, third.Key = "b", "c"
		v.Tasks = []exerciseModel.Task{first, second, third}
		change(v.Tasks)
		return v.ValidateDocument()
	}
	for name, c := range map[string]struct {
		change  func([]exerciseModel.Task)
		refused bool
	}{
		"one step of all":             {func(t []exerciseModel.Task) { t[1].WithPrevious, t[2].WithPrevious = true, true }, false},
		"waiting for an earlier step": {func(t []exerciseModel.Task) { t[2].Requires = []string{"a"} }, false},
		"the first joins nothing":     {func(t []exerciseModel.Task) { t[0].WithPrevious = true }, true},
		"waiting inside the step":     {func(t []exerciseModel.Task) { t[1].WithPrevious, t[1].Requires = true, []string{"a"} }, true},
		"waiting inside, through a third": {func(t []exerciseModel.Task) {
			t[1].WithPrevious, t[2].WithPrevious, t[2].Requires = true, true, []string{"a"}
		}, true},
	} {
		err := steps(c.change)
		if got := errors.Is(err, exerciseModel.ErrTaskStageInvalid.Err()); got != c.refused || !c.refused && err != nil {
			t.Errorf("%s: %v", name, err)
		}
	}
}
