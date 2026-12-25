package exercise

import "github.com/cybericebox/platform/backend/internal/exercisedoc"

// The parts of the document reader the tests of this package look at on their own (see internal/exercisedoc).
var (
	decodeArchiveV2     = exercisedoc.DecodeStrict
	probeArchiveSchema  = exercisedoc.ProbeSchema
	stripJSONComments   = exercisedoc.StripJSONComments
	plainTextToDocument = exercisedoc.PlainTextToDocument
	descriptionToRaw    = exercisedoc.DescriptionToRaw
)
