package exercise

import (
	"bytes"
	"context"
	"testing"
	"time"

	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
)

// SetClock fixes the time of the lease checks.
func (u *ExerciseUseCase) SetClock(now func() time.Time) { u.clock = now }

// SameTestGroup exposes the group filter to the external tests.
var SameTestGroup = sameTestGroup

// FileUse, AssignExportPaths and ExportName expose the export layout to the external tests.
type FileUse = fileUse

var (
	AssignExportPaths   = assignExportPaths
	ExportName          = exportName
	NormalizeContentIDs = normalizeContentIDs
)

// DefaultLimits are the default archive limits, for the tests that read or write an archive under them.
func DefaultLimits() exerciseModel.ArchiveLimits { return exerciseModel.DefaultArchiveLimits() }

// InspectBytes inspects an archive held in memory under the default limits, as the save of a brain archive does.
func InspectBytes(u *ExerciseUseCase, archive []byte) (InspectedArchive, error) {
	return u.InspectArchive(bytes.NewReader(archive), int64(len(archive)), DefaultLimits())
}

// EditTargetOf is EditedArchiveTarget of an archive held in memory.
func EditTargetOf(u *ExerciseUseCase, actor Actor, archive []byte) (EditTarget, error) {
	inspected, err := InspectBytes(u, archive)
	if err != nil {
		return EditTarget{}, err
	}
	return u.EditedArchiveTarget(context.Background(), actor, inspected)
}

// Limits are small archive limits (archive, one entry, all entries unpacked, entries), so a test needs no hundreds
// of MiB.
func Limits(archive, entry, unpacked int64, entries int) exerciseModel.ArchiveLimits {
	return exerciseModel.ArchiveLimits{ArchiveBytes: archive, EntryBytes: entry, UnpackedBytes: unpacked, Entries: entries}
}

// SetImportStateRetryDelay shortens the wait between writes of an import's outcome.
func SetImportStateRetryDelay(t testing.TB, d time.Duration) {
	old := importStateRetryDelay
	importStateRetryDelay = d
	t.Cleanup(func() { importStateRetryDelay = old })
}

// SetImportHeartbeat shortens the beat of a running import.
func SetImportHeartbeat(t testing.TB, d time.Duration) {
	old := importHeartbeatEvery
	importHeartbeatEvery = d
	t.Cleanup(func() { importHeartbeatEvery = old })
}

// SecretValueGroups lets the external tests group the secrets of stored variants like a read does.
func SecretValueGroups(u *ExerciseUseCase, variants []exerciseModel.Variant) [][][]int {
	return u.secretValueGroups(variants)
}

// ImportedVersionPublishable prepares an archive the way an import does and then runs the publish validation of the
// one version it brings. An import itself never publishes, so this is how a test learns whether the document would
// later pass the publish gate.
func (u *ExerciseUseCase) ImportedVersionPublishable(ctx context.Context, archive []byte) error {
	parsed, protected, err := parseExerciseArchive(archive, "", DefaultLimits())
	if err != nil {
		return err
	}
	if err = u.validateImportContent(ctx, &parsed, protected); err != nil {
		return err
	}
	return parsed.Versions[0].ValidateForPublish()
}
