package exercise

import (
	"context"
	"io"
	"strings"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	exerciseModel "github.com/cybericebox/backend/internal/model/exercise"
	mediaModel "github.com/cybericebox/backend/internal/model/media"
)

type contentStore map[uuid.UUID]string

func (s contentStore) GetFile(_ context.Context, id uuid.UUID) (mediaModel.File, error) {
	body, ok := s[id]
	if !ok {
		return mediaModel.File{}, mediaModel.ErrFileNotFound.Err()
	}
	return mediaModel.File{ID: id, SizeBytes: int64(len(body))}, nil
}

func (s contentStore) StreamFile(ctx context.Context, id uuid.UUID) (io.ReadCloser, mediaModel.File, error) {
	file, err := s.GetFile(ctx, id)
	return io.NopCloser(strings.NewReader(s[id])), file, err
}

// The type of a theory picture is read from its content, also when the file is shorter than what is looked at.
func TestRequireContentMedia(t *testing.T) {
	picture, archive := uuid.Must(uuid.NewV4()), uuid.Must(uuid.NewV4())
	u := &ExerciseUseCase{files: contentStore{picture: "\x89PNG\r\n\x1a\n", archive: "PK\x03\x04"}}
	variants := func(id uuid.UUID) []exerciseModel.Variant {
		return []exerciseModel.Variant{{Tasks: []exerciseModel.Task{{Kind: exerciseModel.TaskKindTheory, Content: []exerciseModel.ContentBlock{
			{Type: exerciseModel.ContentImage, FileID: id},
		}}}}}
	}
	require.NoError(t, u.requireContentMedia(context.Background(), variants(picture)))
	require.ErrorIs(t, u.requireContentMedia(context.Background(), variants(archive)), exerciseModel.ErrTheoryMediaType.Err())
}
