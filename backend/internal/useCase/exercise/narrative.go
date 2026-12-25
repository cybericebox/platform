package exercise

import (
	"context"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/model"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	mediaModel "github.com/cybericebox/platform/backend/internal/model/media"
)

// requireNarrative checks the story and the cover of a version about to be saved: the documents have
// their shape, the files and the cover are a stored raster picture the caller may attach (see requireFilesClaimable).
func (u *ExerciseUseCase) requireNarrative(ctx context.Context, exerciseID, by uuid.UUID, narrative exerciseModel.Narrative) error {
	if err := narrative.Validate(); err != nil {
		return err
	}
	files := make([]uuid.UUID, 0, len(narrative.Files))
	for _, file := range narrative.Files {
		files = append(files, file.FileID)
	}
	if narrative.CoverFileID == nil {
		return u.requireFilesClaimable(ctx, exerciseID, by, files)
	}
	cover := *narrative.CoverFileID
	types, err := u.exercises.FileContentTypes(ctx, []uuid.UUID{cover})
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to check the cover").Err()
	}
	contentType, exists := types[cover]
	if !exists {
		return mediaModel.ErrFileNotFound.Err()
	}
	if !mediaModel.IsRasterType(contentType) {
		return exerciseModel.ErrNarrativeInvalid.WithPublicContext("field", "cover").Err()
	}
	return u.requireFilesClaimable(ctx, exerciseID, by, append(files, cover))
}
