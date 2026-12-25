package exercise

import (
	coverModel "github.com/cybericebox/platform/backend/internal/model/cover"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
)

// cover is the generated cover of a module as the caller reads it: from the name, tags and description shown to them.
func cover(e exerciseModel.Exercise, name string, tags []string, description string) *coverModel.Cover {
	return coverModel.Make(coverModel.Module(e.ID, e.IsEventScoped(), e.ForkedFromExerciseID), name, tags, description)
}
