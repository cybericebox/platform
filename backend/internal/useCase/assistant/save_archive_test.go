package assistant_test

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"net/http"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	assistantModel "github.com/cybericebox/platform/backend/internal/model/assistant"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	exerciseUseCase "github.com/cybericebox/platform/backend/internal/useCase/exercise"
)

// A finished task archive is stored as it arrives and read from the storage: how large it may be depends on whether it holds
// image files, and the stored file stays only while a background job reads it.

const smallLimit = 1 << 10

var bigArchive = bytes.Repeat([]byte("image-bytes."), 1<<10) // over smallLimit

func bigArchiveRig(t *testing.T, images bool) *saveRig {
	t.Helper()
	s := newSaveRig(t, images)
	s.importer.limit = smallLimit
	s.archive = func(w http.ResponseWriter) {
		w.Header().Set("Content-Type", "application/zip")
		_, _ = w.Write(bigArchive)
	}
	return s
}

func assertNoClaim(t *testing.T, s *saveRig) {
	t.Helper()
	_, found := s.saves.row("s1")
	assert.False(t, found, "no claim is left behind")
}

func TestSaveAcceptsAnArchiveWithImagesOverTheArchiveLimitAndKeepsItForTheJob(t *testing.T) {
	s := bigArchiveRig(t, true)
	s.importer.setJob(running())

	done, err := s.save(t)

	require.NoError(t, err)
	assert.False(t, done)
	lim := exerciseModel.ArchiveLimits{ArchiveBytes: smallLimit}
	assert.Equal(t, lim.WithImagesBytes(), s.files.maxBytes, "stored up to the limit of an archive with images")
	assert.Equal(t, bigArchive, s.files.body)
	assert.Equal(t, bigArchive, s.importer.inspected, "read from the stored file")
	assert.Equal(t, exerciseUseCase.QueueImportInput{Source: exerciseModel.ImportSourceFile, SourceID: fileID, CreatedBy: userOne}, s.importer.queued)
	assert.Equal(t, 1, s.line.count("upload"), "the file is stored once")
	assert.Empty(t, s.files.discarded, "the queued job reads it")
	sum := sha256.Sum256(bigArchive)
	assert.Equal(t, hex.EncodeToString(sum[:]), s.saves.hash[key("s1", userOne)])
}

func TestSaveRefusesAnArchiveWithoutImagesOverTheArchiveLimit(t *testing.T) {
	s := bigArchiveRig(t, false)

	_, err := s.save(t)

	require.ErrorIs(t, err, exerciseModel.ErrArchiveTooLarge.Err())
	assert.Equal(t, []string{"brain:archive", "upload", "discard"}, s.line.list())
	assertNoClaim(t, s)
}

func TestSaveRefusesABodyOverTheCapOfTheStorageAsTooLarge(t *testing.T) {
	s := bigArchiveRig(t, true)
	s.files.full = 16

	_, err := s.save(t)

	require.ErrorIs(t, err, exerciseModel.ErrArchiveTooLarge.Err())
	assert.Equal(t, []string{"brain:archive", "upload"}, s.line.list(), "nothing was stored, so nothing is removed")
	assertNoClaim(t, s)
}

func TestSaveOfATruncatedBodyStoresNothing(t *testing.T) {
	s := newSaveRig(t, false)
	s.archive = func(w http.ResponseWriter) {
		w.Header().Set("Content-Type", "application/zip")
		w.Header().Set("Content-Length", "1000")
		_, _ = w.Write(archive) // the connection closes short of the announced length
	}

	_, err := s.save(t)

	require.Error(t, err)
	assert.Equal(t, []string{"brain:archive", "upload"}, s.line.list())
	assert.Nil(t, s.files.body)
	assertNoClaim(t, s)
}

func TestSaveRemovesTheStoredArchiveOnEveryExitWithoutAJob(t *testing.T) {
	for name, c := range map[string]struct {
		images  bool
		arrange func(s *saveRig)
	}{
		"imported at once": {arrange: func(*saveRig) {}},
		"broken archive":   {arrange: func(s *saveRig) { s.importer.inspectErr = errors.New("zip: not a valid zip file") }},
		"secret value":     {arrange: func(s *saveRig) { s.importer.carriesValue = true }},
		"no right":         {arrange: func(s *saveRig) { s.importer.authErr = exerciseModel.ErrExerciseForbidden.Err() }},
		"lost claim":       {images: true, arrange: func(s *saveRig) { s.saves.lose = true }},
		"failed import":    {arrange: func(s *saveRig) { s.importer.err = exerciseModel.ErrExerciseForbidden.Err() }},
		"refused job": {images: true, arrange: func(s *saveRig) {
			s.importer.queueErr = assistantModel.ErrAssistantImportFailed.Err()
		}},
	} {
		t.Run(name, func(t *testing.T) {
			s := newSaveRig(t, c.images)
			c.arrange(s)
			_, _ = s.save(t)
			assert.Equal(t, []uuid.UUID{fileID}, s.files.discarded)
		})
	}
}

// An edit that rebuilt an image is larger than the archive limit: it is previewed, committed and then read by the job from
// the one stored file.
func TestSaveOfAnEditWithARebuiltImageKeepsTheStoredFileForTheJob(t *testing.T) {
	s := editRig(t, false)
	s.importer.hasImages = true
	s.importer.limit = smallLimit
	s.importer.commitStart = exerciseUseCase.ArchiveImportStart{JobID: jobID}
	s.archive = func(w http.ResponseWriter) {
		w.Header().Set("Content-Type", "application/zip")
		_, _ = w.Write(bigArchive)
	}

	done, err := s.save(t)

	require.NoError(t, err)
	assert.False(t, done)
	assert.Equal(t, []string{"brain:archive", "upload", "preview", "commit"}, s.line.list())
	assert.Equal(t, fileID, s.importer.commitIn.FileID)
	assert.Empty(t, s.files.discarded)
}
