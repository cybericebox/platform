// Package exercisedoc reads the exercise document of a task archive (cib-exercise/1.0 and 2.0) into the domain model,
// with every rule the strict import applies to the document itself. It is light on purpose: no database, network client
// or configuration, so the import (internal/useCase/exercise) and pkg/exercisecheck share it.
package exercisedoc

import "strings"

// The document types keep their own names (the JSON Schema of the document is generated from them by those names);
// the aliases below are how other packages reach them.
type (
	Doc           = archiveDocV2
	Edit          = archiveEditV2
	Exercise      = archiveExerciseV2
	Version       = archiveVersionV2
	Narrative     = archiveNarrativeV2
	Variant       = archiveVariantV2
	Task          = archiveTaskV2
	Check         = archiveCheckV2
	Answer        = archiveAnswerV2
	State         = archiveStateV2
	Condition     = archiveConditionV2
	FileCheck     = archiveFileCheckV2
	CustomCheck   = archiveCustomCheckV2
	Attachment    = archiveAttachmentV2
	Hint          = archiveHintV2
	Topology      = archiveTopologyV2
	Device        = archiveDeviceV2
	EnvVar        = archiveEnvVarV2
	Bootstrap     = archiveBootstrapV2
	BootstrapFile = archiveBootstrapFileV2
	Variable      = archiveVariableV2
	Connection    = archiveConnectionV2
	Endpoint      = archiveEndpointV2
	Interval      = archiveInterval
	Image         = archiveImageV2
	Content       = archiveContentV2
	Option        = archiveOptionV2
	Pair          = archivePairV2
	Item          = archiveItemV2
)

// The versions of the document's schema key.
const (
	Schema       = archiveSchema
	SchemaTheory = archiveSchemaTheory
)

// MaxAttachmentNameRunes caps the shown name of an attachment.
const MaxAttachmentNameRunes = maxAttachmentNameRunes

// The sources of a module travel in the reserved folder sources/ of its task folder.
const (
	SourcesFolder = "sources"
	SourcesPrefix = SourcesFolder + "/"
)

var (
	// Invalid raises ErrArchiveInvalid with the reason shown to the author.
	Invalid = archiveInvalid
	// BothDocuments, UnsupportedSchema and ImageFileUnsupported raise the errors of those names.
	BothDocuments        = archiveBothDocuments
	UnsupportedSchema    = archiveUnsupportedSchema
	ImageFileUnsupported = archiveImageFileUnsupported
	// PathInvalid, FileUnlinked and FileMissing raise the errors about a path or a file of the archive.
	PathInvalid  = archivePathInvalid
	FileUnlinked = archiveFileUnlinked
	FileMissing  = archiveFileMissing
	// CheckLinkPath cleans a link of the document and refuses an unsafe one.
	CheckLinkPath = checkLinkPath
	// SafeArchivePath reports whether an entry name may be kept in an archive.
	SafeArchivePath = safeArchivePath
	// DecodeStrict, ProbeSchema, StripJSONComments, DescriptionToRaw and PlainTextToDocument are the steps of Decode.
	DecodeStrict        = decodeArchiveV2
	ProbeSchema         = probeArchiveSchema
	StripJSONComments   = stripJSONComments
	DescriptionToRaw    = descriptionToRaw
	PlainTextToDocument = plainTextToDocument
	// NoVersions raises the refusal of a document that brings no version.
	NoVersions = noVersions
	// FreshID is a new id.
	FreshID = freshID
	// SortedNames are the names of the files, sorted.
	SortedNames = sortedArchiveNames
)

// InSources tells whether a path relative to a task folder is the reserved folder or lies in it.
func InSources(name string) bool { return inSources(name) }

func inSources(name string) bool {
	return name == SourcesFolder || strings.HasPrefix(name, SourcesPrefix)
}
