package exercise

import "github.com/cybericebox/platform/backend/internal/exercisedoc"

// The document of a task archive is read by internal/exercisedoc (pkg/exercisecheck uses the same code). The names the
// import and the export know it by are here.
type (
	archiveDocV2           = exercisedoc.Doc
	archiveEditV2          = exercisedoc.Edit
	archiveExerciseV2      = exercisedoc.Exercise
	archiveVersionV2       = exercisedoc.Version
	archiveNarrativeV2     = exercisedoc.Narrative
	archiveVariantV2       = exercisedoc.Variant
	archiveTaskV2          = exercisedoc.Task
	archiveCheckV2         = exercisedoc.Check
	archiveAnswerV2        = exercisedoc.Answer
	archiveStateV2         = exercisedoc.State
	archiveConditionV2     = exercisedoc.Condition
	archiveFileCheckV2     = exercisedoc.FileCheck
	archiveCustomCheckV2   = exercisedoc.CustomCheck
	archiveAttachmentV2    = exercisedoc.Attachment
	archiveHintV2          = exercisedoc.Hint
	archiveTopologyV2      = exercisedoc.Topology
	archiveDeviceV2        = exercisedoc.Device
	archiveEnvVarV2        = exercisedoc.EnvVar
	archiveBootstrapV2     = exercisedoc.Bootstrap
	archiveBootstrapFileV2 = exercisedoc.BootstrapFile
	archiveVariableV2      = exercisedoc.Variable
	archiveConnectionV2    = exercisedoc.Connection
	archiveEndpointV2      = exercisedoc.Endpoint
	archiveInterval        = exercisedoc.Interval
	archiveImageV2         = exercisedoc.Image
	archiveContentV2       = exercisedoc.Content
	archiveOptionV2        = exercisedoc.Option
	archivePairV2          = exercisedoc.Pair
	archiveItemV2          = exercisedoc.Item
	exportedFile           = exercisedoc.File
)

const (
	archiveSchema          = exercisedoc.Schema
	archiveSchemaTheory    = exercisedoc.SchemaTheory
	maxAttachmentNameRunes = exercisedoc.MaxAttachmentNameRunes
	maxExerciseDocBytes    = exercisedoc.MaxDocumentBytes
)

var (
	freshID                     = exercisedoc.FreshID
	archiveInvalid              = exercisedoc.Invalid
	archiveBothDocuments        = exercisedoc.BothDocuments
	archiveImageFileUnsupported = exercisedoc.ImageFileUnsupported
	archivePathInvalid          = exercisedoc.PathInvalid
	archiveFileUnlinked         = exercisedoc.FileUnlinked
	archiveFileMissing          = exercisedoc.FileMissing
	checkLinkPath               = exercisedoc.CheckLinkPath
	safeArchivePath             = exercisedoc.SafeArchivePath
	sortedArchiveNames          = exercisedoc.SortedNames
)

// toParsed maps a document to the domain; an image file is refused.
func toParsed(d archiveDocV2, files map[string][]byte) (ParsedExerciseArchive, error) {
	return toParsedWithImages(d, files, nil)
}

// toParsedWithImages is toParsed for a folder whose device image files were read aside (images, by path relative to the
// folder): a device naming one gets a marker image the import replaces with the pushed image's platform reference.
// nil images: an image file is refused.
func toParsedWithImages(d archiveDocV2, files map[string][]byte, images map[string]*archiveImageFile) (ParsedExerciseArchive, error) {
	var names map[string]string
	if images != nil {
		names = make(map[string]string, len(images))
		for path, image := range images {
			names[path] = image.Name
		}
	}
	read, err := d.ToParsed(exercisedoc.Input{Files: files, Images: names})
	if err != nil {
		return ParsedExerciseArchive{}, err
	}
	parsed := ParsedExerciseArchive{
		SourceExerciseID: read.SourceExerciseID,
		EditBase:         editBase(d.Edit),
		Exercise:         read.Exercise,
		Versions:         read.Versions,
		Files:            files,
		FileMeta:         read.FileMeta,
		FilePaths:        read.FilePaths,
	}
	for _, image := range read.Images {
		parsed.Images = append(parsed.Images, ParsedArchiveImage{Path: image.Path, Device: image.Device, Marker: image.Marker, file: images[image.Path]})
	}
	return parsed, nil
}
