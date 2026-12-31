package seed

import (
	"testing"

	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
)

func TestStepsModule(t *testing.T) {
	spec := stepsModule()
	version := exerciseModel.ExerciseVersion{Name: spec.Name, Description: spec.Description, Tags: spec.Tags, Variants: spec.variants()}
	if err := version.ValidateForPublish(); err != nil {
		t.Fatalf("the module cannot be published: %v", err)
	}
	var joined []string
	for _, task := range version.Variants[0].Tasks {
		if task.WithPrevious {
			joined = append(joined, task.Key)
		}
	}
	if len(joined) != 4 {
		t.Fatalf("one step of a theory, two questions, a theory and a question: joined %v", joined)
	}
}
