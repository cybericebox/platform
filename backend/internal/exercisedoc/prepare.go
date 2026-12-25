package exercisedoc

import exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"

// What the import does with the versions of a document it has read, in its order. The import runs these functions and
// stops at the first failure; pkg/exercisecheck runs the same ones and takes every failure.

// KeepImportVersion reduces the versions of a document to the one an import brings (see
// exerciseModel.WorkingImportVersion), as a draft whatever the document called it: an import never publishes. number is
// its 1-based position in the document; a document without versions gives none and 0.
func KeepImportVersion(versions []exerciseModel.ExerciseVersion) (kept []exerciseModel.ExerciseVersion, number int) {
	selected := exerciseModel.WorkingImportVersion(versions)
	if selected < 0 {
		return versions, 0
	}
	version := versions[selected]
	version.Status = exerciseModel.VersionStatusDraft
	version.PublishedAt = nil
	version.Label = ""
	return []exerciseModel.ExerciseVersion{version}, selected + 1
}

// Preparation is what the caller of PrepareVersions decides.
type Preparation struct {
	// Fail takes a failure of the version at that index; an error it returns ends the preparation with that error.
	Fail func(index int, failure error) error
	// Platform is the gate of the platform on the content of the version at that index (nil: none).
	Platform func(index int) error
	// Secrets is the rule about secret values, which depends on the archive around the document (nil: none).
	Secrets func() error
}

// PrepareVersions checks the versions an import brings and makes them final: linked variants rebuilt from their bases,
// the authored metadata in its stored form, an id for everything that has none. The other errors it returns are about
// the versions as a whole (no version, a link that cannot be).
func PrepareVersions(versions []exerciseModel.ExerciseVersion, by Preparation) error {
	// A linked variant holds only its own parts in the document: the base fills in the rest before the checks.
	if err := syncLinks(versions); err != nil {
		return err
	}
	if len(versions) == 0 {
		return archiveInvalid("versions: at least one version is required")
	}
	for i := range versions {
		for failure := range versions[i].ImportContentFailures() {
			if err := by.Fail(i, failure); err != nil {
				return err
			}
		}
	}
	for i := range versions {
		if by.Platform != nil {
			if err := by.Platform(i); err != nil {
				return err
			}
		}
	}
	for i := range versions {
		for failure := range versions[i].MetadataFailures() {
			if err := by.Fail(i, failure); err != nil {
				return err
			}
		}
		// Refused metadata stays as written.
		_ = versions[i].NormalizeMetadata()
	}
	if by.Secrets != nil {
		if err := by.Secrets(); err != nil {
			return err
		}
	}
	// A secret is bound to its variant id: the ids are final before anything is sealed.
	for i := range versions {
		exerciseModel.NormalizeContentIDs(versions[i].Variants)
	}
	// The ids the base just got (tasks, hints, devices, placeholder keys) flow into its linked variants.
	return syncLinks(versions)
}

func syncLinks(versions []exerciseModel.ExerciseVersion) error {
	for i := range versions {
		if err := versions[i].SyncLinkedVariants(); err != nil {
			return err
		}
	}
	return nil
}
