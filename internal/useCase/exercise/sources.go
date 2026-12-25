package exercise

import (
	"archive/zip"
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"path"
	"strings"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/backend/internal/model"
	exerciseModel "github.com/cybericebox/backend/internal/model/exercise"
	mediaModel "github.com/cybericebox/backend/internal/model/media"
)

// The sources of a module travel in the reserved folder sources/ of its task folder. No document may link a file in
// it, so none of them can reach a participant; the platform keeps them as one private zip with the version.
const (
	sourcesFolder   = "sources"
	sourcesPrefix   = sourcesFolder + "/"
	sourcesPackName = "sources.zip"
)

// inSources tells whether a path relative to a task folder is the reserved folder or lies in it.
func inSources(name string) bool {
	return name == sourcesFolder || strings.HasPrefix(name, sourcesPrefix)
}

// sourceEntries tells which archive paths are sources: those under sources/ of a task folder. A document that lies
// there (source code may well hold an exercise.json) marks no task folder.
func sourceEntries(names []string) func(string) bool {
	var folders []string
	for _, name := range names {
		if isDocumentEntry(name) {
			folders = append(folders, strings.TrimPrefix(path.Dir(name)+"/", "./"))
		}
	}
	return func(name string) bool {
		for _, folder := range folders {
			if strings.HasPrefix(name, folder+sourcesPrefix) {
				return true
			}
		}
		return false
	}
}

// takeSources is the sources among the files of one task folder, by path relative to sources/.
func takeSources(files map[string][]byte) map[string][]byte {
	out := map[string][]byte{}
	for name, body := range files {
		if rel, ok := strings.CutPrefix(name, sourcesPrefix); ok {
			out[rel] = body
		}
	}
	return out
}

// sourcesFingerprint identifies the sources by names and bytes ("" for none).
func sourcesFingerprint(files map[string][]byte) string {
	if len(files) == 0 {
		return ""
	}
	h := sha256.New()
	for _, name := range sortedArchiveNames(files) {
		encoded, _ := json.Marshal([]any{name, len(files[name])})
		_, _ = h.Write(encoded)
		_, _ = h.Write(files[name])
	}
	return hex.EncodeToString(h.Sum(nil))
}

// mediaSourcesWriter stores the packed sources: a private (encrypted) file whose size the archive limits bound.
type mediaSourcesWriter interface {
	UploadLargeFile(ctx context.Context, name, contentType string, r io.Reader, createdBy uuid.UUID, maxBytes int64) (mediaModel.File, error)
}

// storeSources packs the sources and stores them. The file has no creator: an uploader may download their own file
// whatever their rights, and sources are read only through an export.
func (u *ExerciseUseCase) storeSources(ctx context.Context, files map[string][]byte) (*exerciseModel.Sources, error) {
	if len(files) == 0 {
		return nil, nil
	}
	writer, ok := u.media.(mediaSourcesWriter)
	if !ok {
		return nil, fmt.Errorf("media storage is not available for the sources")
	}
	var packed bytes.Buffer
	zw := zip.NewWriter(&packed)
	sources := &exerciseModel.Sources{Hash: sourcesFingerprint(files), Files: len(files)}
	for _, name := range sortedArchiveNames(files) {
		header := &zip.FileHeader{Name: name, Method: zip.Deflate}
		if expandsTooFar(files[name]) {
			header.Method = zip.Store
		}
		w, err := zw.CreateHeader(header)
		if err != nil {
			return nil, err
		}
		if _, err = w.Write(files[name]); err != nil {
			return nil, err
		}
		sources.Size += int64(len(files[name]))
	}
	if err := zw.Close(); err != nil {
		return nil, err
	}
	file, err := writer.UploadLargeFile(ctx, sourcesPackName, "application/zip", bytes.NewReader(packed.Bytes()), uuid.Nil, int64(packed.Len()))
	if err != nil {
		return nil, err
	}
	sources.FileID = file.ID
	return sources, nil
}

// readSources unpacks the stored sources within the archive limits.
func (u *ExerciseUseCase) readSources(ctx context.Context, sources exerciseModel.Sources, lim exerciseModel.ArchiveLimits) (map[string][]byte, error) {
	_, body, _, err := u.streamExportedFile(ctx, sources.FileID)
	if err != nil {
		return nil, err
	}
	zr, err := zip.NewReader(bytes.NewReader(body), int64(len(body)))
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("The stored sources cannot be read").Err()
	}
	out := make(map[string][]byte, len(zr.File))
	budget := newArchiveBudget(lim)
	for _, f := range zr.File {
		if err = budget.check(len(zr.File), f.UncompressedSize64, f.CompressedSize64); err != nil {
			return nil, err
		}
		rc, err := f.Open()
		if err != nil {
			return nil, err
		}
		out[f.Name], err = budget.read(rc)
		_ = rc.Close()
		if err != nil {
			return nil, err
		}
	}
	return out, nil
}
