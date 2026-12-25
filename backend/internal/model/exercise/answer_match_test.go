package exerciseModel

import (
	"maps"
	"slices"
	"strings"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestTryTextAnswer(t *testing.T) {
	keep := false
	for name, c := range map[string]struct {
		answer AnswerCheck
		typed  string
		match  bool
	}{
		"spelling":                {AnswerCheck{Accept: []string{"Nmap", "network mapper"}}, " network mapper ", true},
		"case matters":            {AnswerCheck{Accept: []string{"Nmap"}}, "nmap", false},
		"case ignored":            {AnswerCheck{Accept: []string{"Nmap"}, IgnoreCase: true}, "NMAP", true},
		"spaces kept":             {AnswerCheck{Accept: []string{"Nmap"}, Trim: &keep}, "Nmap ", false},
		"whole pattern":           {AnswerCheck{Pattern: "port ?22"}, "port22", true},
		"part of the pattern":     {AnswerCheck{Pattern: "22"}, "1022", false},
		"either one is enough":    {AnswerCheck{Accept: []string{"ssh"}, Pattern: "secure shell"}, "secure shell", true},
		"nothing typed":           {AnswerCheck{Pattern: "a+"}, "   ", false},
		"wrong for both of them":  {AnswerCheck{Accept: []string{"ssh"}, Pattern: "secure shell"}, "telnet", false},
		"values are not spelling": {AnswerCheck{Accept: []string{"ssh"}, Values: []string{"telnet"}}, "telnet", false},
	} {
		match, err := TryTextAnswer(c.answer, c.typed)
		require.NoError(t, err, name)
		assert.Equal(t, c.match, match, name)
	}
}

func TestTryTextAnswerRefusesBadInput(t *testing.T) {
	for name, a := range map[string]AnswerCheck{
		"nothing to check against": {},
		"broken pattern":           {Pattern: "("},
		"long pattern":             {Pattern: strings.Repeat("a", MaxPatternRunes+1)},
		"too many spellings":       {Accept: make([]string, MaxAcceptedSpellings+1)},
	} {
		_, err := TryTextAnswer(a, "x")
		require.ErrorIs(t, err, ErrAnswerInvalid.Err(), name)
	}
	_, err := TryTextAnswer(AnswerCheck{Accept: []string{"x"}}, strings.Repeat("x", 1<<20))
	require.Error(t, err)
}

// The order a reader gets the options and the columns in does not depend on the order the author listed them in.
func TestWithoutSolutionOrderIgnoresTheAuthorsOrder(t *testing.T) {
	options := choice(AnswerTypeOne, true, false, false, false)
	table := matching()
	for _, answer := range []AnswerCheck{options, table} {
		turned := answer
		turned.Options = slices.Clone(answer.Options)
		turned.Pairs = slices.Clone(answer.Pairs)
		slices.Reverse(turned.Options)
		slices.Reverse(turned.Pairs)
		assert.Equal(t, answer.redacted(), turned.redacted())
	}
}

type storedFiles map[uuid.UUID]struct {
	size int64
	head string
}

func (s storedFiles) Size(id uuid.UUID) (int64, error)  { return s[id].size, nil }
func (s storedFiles) Head(id uuid.UUID) ([]byte, error) { return []byte(s[id].head), nil }

// A theory picture or film over its limit or of another type is refused at the block that names it.
func TestValidateContentMedia(t *testing.T) {
	const png, mp4, zip = "\x89PNG\r\n\x1a\n", "\x00\x00\x00\x18ftypisom", "PK\x03\x04"
	image, video, file := newID(), newID(), newID()
	variant := Variant{Tasks: []Task{{Kind: TaskKindTheory, Name: "read", Content: []ContentBlock{
		{Type: ContentImage, FileID: image}, {Type: ContentVideo, FileID: video}, {Type: ContentFile, FileID: file, Name: "a.bin"},
		{Type: ContentImage}, // no file chosen yet: a draft keeps it
	}}}}
	files := storedFiles{image: {MaxTheoryImageBytes, png}, video: {MaxTheoryVideoBytes, mp4}, file: {MaxTheoryVideoBytes + 1, zip}}
	require.NoError(t, variant.ValidateContentMedia(files))

	for name, c := range map[string]struct {
		id   uuid.UUID
		size int64
		head string
		want error
	}{
		"big picture":        {image, MaxTheoryImageBytes + 1, png, ErrTheoryMediaTooLarge.Err()},
		"big video":          {video, MaxTheoryVideoBytes + 1, mp4, ErrTheoryMediaTooLarge.Err()},
		"archive as picture": {image, 1, zip, ErrTheoryMediaType.Err()},
		"video as picture":   {image, 1, mp4, ErrTheoryMediaType.Err()},
		"picture as video":   {video, 1, png, ErrTheoryMediaType.Err()},
		"animated picture":   {image, 1, "GIF89a....", ErrTheoryMediaType.Err()},
	} {
		changed := maps.Clone(files)
		changed[c.id] = struct {
			size int64
			head string
		}{c.size, c.head}
		require.ErrorIs(t, variant.ValidateContentMedia(changed), c.want, name)
	}
}
