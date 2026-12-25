package exercisedoc

import (
	"crypto/sha256"
	"fmt"
	"mime"
	"path"
	"sort"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/gofrs/uuid"
	"golang.org/x/text/unicode/norm"

	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
)

// maxAttachmentNameRunes caps the shown name of an attachment.
const maxAttachmentNameRunes = 255

// archivePathInvalid is the one place ErrArchivePathInvalid is raised; file is the path as written.
func archivePathInvalid(file, reason string) error {
	return exerciseModel.ErrArchivePathInvalid.WithPublicContext("file", file).WithPublicContext("reason", reason).Err()
}

// archiveFileUnlinked is the one place ErrArchiveFileUnlinked is raised.
func archiveFileUnlinked(file string) error {
	return exerciseModel.ErrArchiveFileUnlinked.WithPublicContext("file", file).Err()
}

// archiveFileMissing is the one place ErrArchiveFileMissing is raised; file is the link as written.
func archiveFileMissing(file string) error {
	return exerciseModel.ErrArchiveFileMissing.WithPublicContext("file", file).Err()
}

// archiveLinks resolves the file links of one task folder's document: each distinct content (SHA-256) gets
// one fresh file id, and every linked path is remembered for the orphan check.
type archiveLinks struct {
	files  map[string][]byte
	byHash map[[sha256.Size]byte]uuid.UUID
	linked map[string]bool
	parsed *Parsed
	// images are the folder's device image files (path in the folder to the archive entry), read aside; nil when not
	// imported.
	images map[string]string
	// assumed: the files are not at hand, so a linked one is taken to be there.
	assumed bool
	// report takes the failures of the variant checks; nil: the first one stops the parse.
	report func(version int, failure error)
	// version is the 1-based position of the version being parsed.
	version int
	// imageMarkers is the marker given to each image file already linked.
	imageMarkers map[string]string
}

func newArchiveLinks(in Input, parsed *Parsed) *archiveLinks {
	parsed.FileMeta = map[uuid.UUID]exportedFile{}
	parsed.FilePaths = map[uuid.UUID]string{}
	return &archiveLinks{files: in.Files, images: in.Images, assumed: in.Assumed, report: in.Report,
		byHash: map[[sha256.Size]byte]uuid.UUID{}, linked: map[string]bool{}, parsed: parsed}
}

// resolve checks one attachment link (a path relative to the task folder) and returns the archive path it names.
func (l *archiveLinks) resolve(file string) (string, error) {
	clean, err := checkLinkPath(file)
	if err != nil {
		return "", err
	}
	if _, isImage := l.images[clean]; isImage {
		return "", archivePathInvalid(file, "a device image file, not an attachment")
	}
	if _, ok := l.files[clean]; !ok && !l.assumed {
		return "", archiveFileMissing(file)
	}
	l.linked[clean] = true
	return clean, nil
}

// checkLinkPath cleans a link and refuses one that is empty, absolute, leaves the task folder, names a reserved
// file or is otherwise unsafe.
func checkLinkPath(file string) (string, error) {
	clean := path.Clean(norm.NFC.String(file))
	switch {
	case file == "":
		return "", archivePathInvalid(file, "empty path")
	case strings.Contains(file, "\\"):
		return "", archivePathInvalid(file, "backslash")
	case strings.HasPrefix(file, "/"):
		return "", archivePathInvalid(file, "absolute path")
	}
	switch {
	case clean == ".." || strings.HasPrefix(clean, "../"):
		return "", archivePathInvalid(file, "leaves the task folder")
	case clean == "exercise.json" || clean == "exercise.yaml" || clean == "manifest.json":
		return "", archivePathInvalid(file, "reserved file")
	case !safeArchivePath(clean):
		return "", archivePathInvalid(file, "unsafe path")
	case inSources(clean):
		return "", archivePathInvalid(file, "reserved folder")
	}
	return clean, nil
}

// image links a device image file; the same file named by several devices is one image (pushed once, under the
// first device's name). It returns the marker the device holds until the image is pushed.
func (l *archiveLinks) image(device, file string) (string, error) {
	clean, err := checkLinkPath(file)
	if err != nil {
		return "", err
	}
	entry, ok := l.images[clean]
	if l.assumed {
		entry, ok = clean, true
	}
	if !ok {
		return "", archiveFileMissing(file)
	}
	l.linked[clean] = true
	if marker, done := l.imageMarkers[clean]; done {
		return marker, nil
	}
	if l.imageMarkers == nil {
		l.imageMarkers = map[string]string{}
	}
	marker := exerciseModel.PendingArchiveImagePrefix + entry
	l.imageMarkers[clean] = marker
	l.parsed.Images = append(l.parsed.Images, LinkedImage{Path: clean, Device: device, Marker: marker})
	return marker, nil
}

// attachment maps one attachment link; where is its 1-based document path.
func (l *archiveLinks) attachment(where string, a archiveAttachmentV2) (exerciseModel.AttachmentRef, error) {
	clean, err := l.resolve(a.File)
	if err != nil {
		return exerciseModel.AttachmentRef{}, err
	}
	name := a.Name
	if name == "" {
		name = path.Base(clean)
	}
	if strings.ContainsAny(name, "/\\") || strings.ContainsFunc(name, unicode.IsControl) {
		return exerciseModel.AttachmentRef{}, archiveInvalid(fmt.Sprintf("%s.name must not contain /, \\ or control characters", where))
	}
	if utf8.RuneCountInString(name) > maxAttachmentNameRunes {
		return exerciseModel.AttachmentRef{}, archiveInvalid(fmt.Sprintf("%s.name is longer than %d characters", where, maxAttachmentNameRunes))
	}
	body := l.files[clean]
	hash := sha256.Sum256(body)
	if l.assumed {
		hash = sha256.Sum256([]byte(clean)) // the content is unknown: each path is its own file
	}
	id, seen := l.byHash[hash]
	if !seen {
		id = freshID()
		l.byHash[hash] = id
		l.parsed.FileMeta[id] = exportedFile{Name: name, ContentType: mime.TypeByExtension(path.Ext(name))}
		l.parsed.FilePaths[id] = clean
	}
	return exerciseModel.AttachmentRef{FileID: id, Name: name}, nil
}

// sourceSize is the size of the archive file a bootstrap file names, for the size check of the document.
func (l *archiveLinks) sourceSize(ref exerciseModel.AttachmentRef) (int64, error) {
	return int64(len(l.files[l.parsed.FilePaths[ref.FileID]])), nil
}

// orphan reports the first (alphabetical) folder file the document does not link to.
func (l *archiveLinks) orphan() error {
	for _, name := range sortedArchiveNames(l.files) {
		if name == "exercise.json" || name == "exercise.yaml" || l.linked[name] || strings.HasPrefix(name, SourcesPrefix) {
			continue
		}
		return archiveFileUnlinked(name)
	}
	return nil
}

func sortedArchiveNames(files map[string][]byte) []string {
	names := make([]string, 0, len(files))
	for name := range files {
		names = append(names, name)
	}
	sort.Strings(names)
	return names
}

func safeArchivePath(n string) bool {
	return n != "" && n != "." && n != ".." && n == path.Clean(n) && !strings.HasPrefix(n, "/") && !strings.HasPrefix(n, "../") && !strings.Contains(n, "\\") && !hasDriveLetter(n) && n != "manifest.json"
}

// hasDriveLetter tells a Windows drive path ("C:/x"): it is absolute there, so an archive may not carry it.
func hasDriveLetter(n string) bool {
	return len(n) >= 2 && n[1] == ':' && (n[0] >= 'a' && n[0] <= 'z' || n[0] >= 'A' && n[0] <= 'Z')
}
