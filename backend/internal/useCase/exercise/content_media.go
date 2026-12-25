package exercise

import (
	"context"
	"errors"
	"io"

	"github.com/gofrs/uuid"

	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	mediaModel "github.com/cybericebox/platform/backend/internal/model/media"
)

// requireContentMedia refuses, at a draft save and at publish, a picture or a film of a theory task over its limit or of another type.
// It reads the file store, so it is called before the transaction (a stored file never changes).
func (u *ExerciseUseCase) requireContentMedia(ctx context.Context, variants []exerciseModel.Variant) error {
	if u.files == nil {
		return nil
	}
	return contentMedia(variants, storedFiles{ctx: ctx, files: u.files})
}

func contentMedia(variants []exerciseModel.Variant, files exerciseModel.StoredFile) error {
	for position, variant := range variants {
		if err := variant.ValidateContentMedia(files); err != nil {
			return exerciseModel.InVariant(err, position+1)
		}
	}
	return nil
}

type storedFiles struct {
	ctx   context.Context
	files IFileReader
}

func (s storedFiles) Size(id uuid.UUID) (int64, error) {
	file, err := s.files.GetFile(s.ctx, id)
	return file.SizeBytes, err
}

func (s storedFiles) Head(id uuid.UUID) ([]byte, error) {
	content, _, err := s.files.StreamFile(s.ctx, id)
	if err != nil {
		return nil, err
	}
	defer func() { _ = content.Close() }()
	head := make([]byte, mediaModel.InlineHeadBytes)
	n, err := io.ReadFull(content, head)
	if err != nil && !errors.Is(err, io.EOF) && !errors.Is(err, io.ErrUnexpectedEOF) {
		return nil, err
	}
	return head[:n], nil
}

// archiveFiles are the files an archive brings, read from its bytes.
type archiveFiles struct{ parsed *ParsedExerciseArchive }

func (a archiveFiles) Size(id uuid.UUID) (int64, error) {
	body, _ := lookupAttachment(a.parsed, id)
	return int64(len(body)), nil
}

func (a archiveFiles) Head(id uuid.UUID) ([]byte, error) {
	body, _ := lookupAttachment(a.parsed, id)
	return body[:min(len(body), mediaModel.InlineHeadBytes)], nil
}
