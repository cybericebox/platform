package exerciseModel

import (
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

// A theory picture or film over its limit is refused at the block that names it.
func TestValidateContentSizes(t *testing.T) {
	image, video, file := newID(), newID(), newID()
	variant := Variant{Tasks: []Task{{Kind: TaskKindTheory, Name: "read", Content: []ContentBlock{
		{Type: ContentImage, FileID: image}, {Type: ContentVideo, FileID: video}, {Type: ContentFile, FileID: file, Name: "a.bin"},
	}}}}
	sizes := map[uuid.UUID]int64{image: MaxTheoryImageBytes, video: MaxTheoryVideoBytes, file: MaxTheoryVideoBytes + 1}
	size := func(id uuid.UUID) (int64, error) { return sizes[id], nil }
	require.NoError(t, variant.ValidateContentSizes(size))
	sizes[image]++
	require.ErrorIs(t, variant.ValidateContentSizes(size), ErrTheoryMediaTooLarge.Err())
	sizes[image], sizes[video] = 1, MaxTheoryVideoBytes+1
	require.ErrorIs(t, variant.ValidateContentSizes(size), ErrTheoryMediaTooLarge.Err())
}
