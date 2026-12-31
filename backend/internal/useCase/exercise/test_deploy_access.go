package exercise

import (
	"context"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/model"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
)

// AuthorizeTestDeploy: write access to the exercise, the version belongs to
// it, the variant belongs to the version, and an event exercise's owner event allows infrastructure. A static variant (no devices) runs no
// laboratory, so the infrastructure check does not apply to it.
func (u *ExerciseUseCase) AuthorizeTestDeploy(ctx context.Context, actor Actor, exerciseID, versionID, variantID uuid.UUID) error {
	if _, err := u.AuthorizeExercise(ctx, actor, exerciseID, ActionWrite); err != nil {
		return err
	}
	version, err := u.GetVersion(ctx, exerciseID, versionID)
	if err != nil {
		return err
	}
	// The variant belongs to the version (a variant of another version or exercise is not found, never tested).
	var variant *exerciseModel.Variant
	for i := range version.Variants {
		if version.Variants[i].ID == variantID {
			variant = &version.Variants[i]
			break
		}
	}
	if variant == nil {
		return exerciseModel.ErrExerciseVersionNotFound.Err()
	}
	if !variant.Topology.HasLab() {
		return nil
	}
	e, err := u.exercises.GetByID(ctx, exerciseID)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get exercise").Err()
	}
	if !e.IsEventScoped() {
		return nil
	}
	if !e.OwnerEventID.Valid {
		return exerciseModel.ErrExerciseInfrastructureNotAllowed.Err()
	}
	allowed, err := u.eventInfrastructure(ctx, e.OwnerEventID.UUID)
	if err != nil {
		return err
	}
	if !allowed {
		return exerciseModel.ErrExerciseInfrastructureNotAllowed.Err()
	}
	return nil
}
