package exercise

import (
	"context"

	"github.com/gofrs/uuid"

	exerciseModel "github.com/cybericebox/backend/internal/model/exercise"
)

// requireContentSizes refuses, at a draft save, a picture or a film of a theory task over its limit. The sizes come from
// the stored file records, so it is called before the transaction (file sizes never change).
func (u *ExerciseUseCase) requireContentSizes(ctx context.Context, variants []exerciseModel.Variant) error {
	if u.files == nil {
		return nil
	}
	return contentSizes(variants, func(id uuid.UUID) (int64, error) {
		file, err := u.files.GetFile(ctx, id)
		return file.SizeBytes, err
	})
}

func contentSizes(variants []exerciseModel.Variant, size func(uuid.UUID) (int64, error)) error {
	for position, variant := range variants {
		if err := variant.ValidateContentSizes(size); err != nil {
			return exerciseModel.InVariant(err, position+1)
		}
	}
	return nil
}
