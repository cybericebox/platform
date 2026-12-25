package exerciseModel

// DocumentLimits are the limits of a task document as the model holds them, for what describes the document outside the
// model (the JSON Schema of the archive). The values are the constants the validation uses.
type DocumentLimits struct {
	// The exercise card. Names are counted in characters after trimming; a tag in bytes.
	NameMin, NameMax, Description, Tags, Tag int
	// A task. Hints are held to HintsMax and HintBytes at publication.
	HintsMax, HintBytes, ContentBlocks, ContentBytes, BlockLabel, FileName int
	ImageBytes, VideoBytes, SubtitlesBytes                                 int64
	// An answer.
	Values, TextRunes, InputHint, Accept, Pattern, ChoicesMin, ChoicesMax, MatchRight, OptionRunes, MatchItemRunes int
	// A task of the variant and a state.
	Requires, Conditions, ExpectationBytes, CustomRunBytes, VariantWeight int
	// StartAfter is the most devices one device may be started after.
	StartAfter int
	// KeyPattern is a task key; VideoIDPatterns the video id of each embed provider.
	KeyPattern      string
	VideoIDPatterns map[EmbedProvider]string
}

// Limits returns the limits of a task document.
func Limits() DocumentLimits {
	videoIDs := make(map[EmbedProvider]string, len(videoIDRe))
	for provider, pattern := range videoIDRe {
		videoIDs[provider] = pattern.String()
	}
	return DocumentLimits{
		NameMin: nameMinLen, NameMax: nameMaxLen, Description: descriptionMaxLen, Tags: tagsMaxCount, Tag: tagMaxLen,
		HintsMax: hintsMaxCount, HintBytes: hintTextMaxLen, ContentBlocks: MaxContentBlocks, ContentBytes: MaxContentBytes,
		BlockLabel: MaxBlockLabelRunes, FileName: maxFileNameRunes, ImageBytes: MaxTheoryImageBytes, VideoBytes: MaxTheoryVideoBytes, SubtitlesBytes: MaxTheorySubtitlesBytes,
		Values: MaxAnswerValues, TextRunes: MaxTextAnswerRunes, InputHint: MaxInputHintRunes, Accept: MaxAcceptedSpellings,
		Pattern: MaxPatternRunes, ChoicesMin: MinChoices, ChoicesMax: MaxChoices, MatchRight: MaxMatchRightItems,
		OptionRunes: MaxOptionRunes, MatchItemRunes: MaxMatchItemRunes,
		Requires: MaxTaskRequires, Conditions: MaxStateConditions, ExpectationBytes: MaxExpectationBytes,
		CustomRunBytes: MaxCustomRunBytes, VariantWeight: MaxVariantWeight, StartAfter: MaxStartAfter,
		KeyPattern: slugRe.String(), VideoIDPatterns: videoIDs,
	}
}
