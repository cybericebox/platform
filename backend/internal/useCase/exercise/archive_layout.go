package exercise

import (
	"io/fs"
	"path"
	"sort"
	"strings"

	"github.com/gofrs/uuid"
	"golang.org/x/text/unicode/norm"
)

// taskFolder is one task inside an archive: Prefix is its directory ("" for the zip root), Files its
// entries with paths relative to it.
type taskFolder struct {
	Prefix string
	Files  map[string][]byte
}

// archiveLitterFiles are the files the operating systems add to a folder on their own: .DS_Store (macOS), Thumbs.db and
// desktop.ini (Windows). They are ignored in any folder, whatever the case of the name.
var archiveLitterFiles = []string{".DS_Store", "Thumbs.db", "desktop.ini"}

// isArchiveLitter is what an operating system adds to a zip on its own: resource forks under __MACOSX/ (macOS)
// and the service files of archiveLitterFiles.
func isArchiveLitter(name string) bool {
	first, _, _ := strings.Cut(name, "/")
	if first == "__MACOSX" {
		return true
	}
	base := path.Base(name)
	for _, litter := range archiveLitterFiles {
		if strings.EqualFold(base, litter) {
			return true
		}
	}
	return false
}

// checkArchiveEntry decides on one zip entry before it is read: a symlink or an unsafe path is refused, a
// directory entry is skipped (only files are kept). The root manifest.json is the one name safeArchivePath
// refuses that an archive may hold. The name is returned in NFC (macOS writes NFD): two entries that are the
// same name once normalized are refused, as is any repeated entry. A backslash in an entry name is a separator
// (some Windows tools write it that way): the name is read with it as a slash, and every path check, the
// drive letter and the duplicate check included, runs on that form.
func checkArchiveEntry(raw string, mode fs.FileMode, seen map[string][]byte) (name string, skip bool, err error) {
	if mode&fs.ModeSymlink != 0 {
		return "", false, archivePathInvalid(raw, "symlink")
	}
	name = norm.NFC.String(strings.ReplaceAll(raw, "\\", "/"))
	if dir, ok := strings.CutSuffix(name, "/"); ok && mode.IsDir() && safeArchivePath(dir) {
		return "", true, nil
	}
	if !safeArchivePath(name) && name != "manifest.json" {
		return "", false, archivePathInvalid(raw, "unsafe path")
	}
	if _, dup := seen[name]; dup {
		return "", false, archivePathInvalid(raw, "duplicate path")
	}
	return name, false, nil
}

// splitTaskFolders groups the archive entries by task folder: every directory whose direct children include
// exercise.json or exercise.yaml, at any depth, the zip root included. A task folder inside another and an
// entry outside every task folder are errors; macOS litter is dropped.
func splitTaskFolders(files map[string][]byte) ([]taskFolder, error) {
	kept := make(map[string][]byte, len(files))
	prefixes := map[string]bool{}
	isSource := sourceEntries(sortedArchiveNames(files))
	for name, body := range files {
		if isArchiveLitter(name) {
			continue
		}
		kept[name] = body
		if base := path.Base(name); (base == "exercise.json" || base == "exercise.yaml") && !isSource(name) {
			dir := path.Dir(name)
			if dir == "." {
				dir = ""
			}
			prefixes[dir] = true
		}
	}
	if len(prefixes) == 0 {
		return nil, archiveInvalid("missing exercise.json or exercise.yaml")
	}
	sorted := make([]string, 0, len(prefixes))
	for prefix := range prefixes {
		sorted = append(sorted, prefix)
	}
	sort.Strings(sorted)
	for _, inner := range sorted {
		for _, outer := range sorted {
			if inner != outer && (outer == "" || strings.HasPrefix(inner, outer+"/")) {
				return nil, archiveInvalid("nested task folder " + inner)
			}
		}
	}
	folders := make([]taskFolder, len(sorted))
	for i, prefix := range sorted {
		folders[i] = taskFolder{Prefix: prefix, Files: map[string][]byte{}}
	}
	names := sortedArchiveNames(kept)
	// No root manifest.json reaches here: validateArchiveManifest checked and removed it while reading.
	for _, name := range names {
		placed := false
		for i, prefix := range sorted {
			if prefix == "" {
				folders[i].Files[name], placed = kept[name], true
				break
			}
			if rel, ok := strings.CutPrefix(name, prefix+"/"); ok {
				folders[i].Files[rel], placed = kept[name], true
				break
			}
		}
		if !placed {
			return nil, archiveFileUnlinked(name)
		}
	}
	return folders, nil
}

// lookupAttachment returns the bytes of an imported file by the id toParsed gave it.
func lookupAttachment(parsed *ParsedExerciseArchive, id uuid.UUID) ([]byte, bool) {
	name, ok := parsed.FilePaths[id]
	if !ok {
		return nil, false
	}
	body, ok := parsed.Files[name]
	return body, ok
}
