package exerciseModel

import (
	"strings"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func newID() uuid.UUID { return uuid.Must(uuid.NewV4()) }

func choice(kind AnswerType, correct ...bool) AnswerCheck {
	a := AnswerCheck{Type: kind}
	for i, c := range correct {
		a.Options = append(a.Options, AnswerOption{ID: newID(), Text: "option " + string(rune('a'+i)), Correct: c})
	}
	return a
}

func matching() AnswerCheck {
	return AnswerCheck{Type: AnswerTypeMatch,
		Pairs:       []AnswerPair{{LeftID: newID(), Left: "22", RightID: newID(), Right: "SSH"}, {LeftID: newID(), Left: "443", RightID: newID(), Right: "HTTPS"}},
		Distractors: []AnswerItem{{ID: newID(), Text: "FTP"}}}
}

func TestAnswerKindShapes(t *testing.T) {
	shared := newID()
	for name, c := range map[string]struct {
		answer AnswerCheck
		field  string
	}{
		"accept":              {AnswerCheck{Type: AnswerTypeText, Accept: []string{"ARP", "arp"}}, ""},
		"accept repeats":      {AnswerCheck{Type: AnswerTypeText, Accept: []string{"ARP", "arp "}, IgnoreCase: true}, "accept"},
		"accept and values":   {AnswerCheck{Type: AnswerTypeText, Accept: []string{"a"}, Values: []string{"b"}}, "values"},
		"pattern":             {AnswerCheck{Type: AnswerTypeText, Pattern: `(tcp )?port ?443`}, ""},
		"pattern broken":      {AnswerCheck{Type: AnswerTypeText, Pattern: `(`}, "pattern"},
		"pattern escapes":     {AnswerCheck{Type: AnswerTypeText, Pattern: `a)|(.*`}, "pattern"},
		"pattern takes empty": {AnswerCheck{Type: AnswerTypeText, Pattern: `a*`}, "pattern"},
		"pattern too big":     {AnswerCheck{Type: AnswerTypeText, Pattern: `(abcdefghij){200}`}, "pattern"},
		"one":                 {choice(AnswerTypeOne, true, false), ""},
		"one with two":        {choice(AnswerTypeOne, true, true), "options"},
		"many":                {choice(AnswerTypeMany, true, true, false), ""},
		"many all right":      {choice(AnswerTypeMany, true, true), "options"},
		"one option":          {choice(AnswerTypeOne, true), "options"},
		"match":               {matching(), ""},
		"one id twice": {AnswerCheck{Type: AnswerTypeMatch, Pairs: []AnswerPair{
			{LeftID: shared, Left: "a", RightID: shared, Right: "b"}, {Left: "c", Right: "d"}}}, "pairs[1]"},
		"options on a flag": {AnswerCheck{Type: AnswerTypeFlag, Options: []AnswerOption{{Text: "x"}}}, "options"},
		"values on choices": {AnswerCheck{Type: AnswerTypeOne, Values: []string{"x"}}, "values"},
	} {
		assert.Equal(t, c.field, validAnswerShape(c.answer), name)
	}
	compiled, ok := CompileAnswerPattern("ab|cd", true)
	require.True(t, ok)
	assert.True(t, compiled.MatchString("CD"))
	assert.False(t, compiled.MatchString("abx"), "the whole answer must match")
}

func TestTheoryTaskShape(t *testing.T) {
	theory := Task{Name: "Read", Key: "read", Kind: TaskKindTheory, Content: []ContentBlock{{Type: ContentEmbed, Provider: EmbedVimeo, VideoID: "123456789"}}}
	require.NoError(t, validateKind(theory))
	for name, change := range map[string]func(*Task){
		"difficulty": func(t *Task) { t.Difficulty = DifficultyEasy },
		"check":      func(t *Task) { t.Check = FlagCheck() },
		"hints":      func(t *Task) { t.Hints = []Hint{{Text: "x"}} },
	} {
		broken := theory
		change(&broken)
		require.ErrorIs(t, validateKind(broken), ErrTaskKindInvalid.Err(), name)
	}
	for name, block := range map[string]ContentBlock{
		"address as video": {Type: ContentEmbed, Provider: EmbedYouTube, VideoID: "https://x.test"},
		"other host":       {Type: ContentEmbed, Provider: "rutube", VideoID: "123456789"},
		"picture, no file": {Type: ContentImage, Name: "a.png"},
		"path as name":     {Type: ContentFile, FileID: newID(), Name: "../a"},
		"substitution":     {Type: ContentText, Doc: []byte(`{"root":{"children":[{"type":"text","text":"{{task.x}}"}]}}`)},
	} {
		broken := theory
		broken.Content = []ContentBlock{block}
		require.Error(t, validateKind(broken), name)
	}
	long := theory
	long.Content = []ContentBlock{{Type: ContentText, Doc: []byte(`{"a":"` + strings.Repeat("x", MaxContentBytes) + `"}`)}}
	require.ErrorIs(t, validateKind(long), ErrTheoryContentInvalid.Err())

	waits := Variant{Tasks: []Task{theory, {Name: "Do", Key: "do", Difficulty: DifficultyEasy, Requires: []string{"read"}, Check: FlagCheck()}}}
	require.ErrorIs(t, waits.ValidateDocument(), ErrTaskRequiresInvalid.Err(), "theory blocks nothing")
}

// A reader who may not see the solution gets nothing that tells it: not in the values, not in the marks, not in the
// pairing, not in the order.
func TestWithoutSolutionCarriesNoKey(t *testing.T) {
	answers := []AnswerCheck{
		{Type: AnswerTypeText, Accept: []string{"SECRET-SPELLING"}, Pattern: "SECRET-PATTERN"},
		{Type: AnswerTypeText, Values: []string{"SECRET-VALUE"}},
		choice(AnswerTypeMany, true, false, false),
		matching(),
	}
	for _, answer := range answers {
		redacted := Task{Check: Check{Answer: &answer}}.WithoutSolution().Check.Answer
		assert.Empty(t, redacted.Values)
		assert.Empty(t, redacted.Accept)
		assert.Empty(t, redacted.Pattern)
		assert.Empty(t, redacted.Pairs)
		assert.Empty(t, redacted.Distractors)
		for _, option := range redacted.Options {
			assert.False(t, option.Correct)
		}
		assert.Len(t, redacted.Options, len(answer.Options))
		assert.Len(t, redacted.Left, len(answer.Pairs))
		assert.Len(t, redacted.Right, len(answer.Pairs)+len(answer.Distractors))
		assert.NotEmpty(t, answer.Key(), "the answer itself is not changed")
	}
}

func TestAnEventRefusesWhatItCannotShow(t *testing.T) {
	version := func(task Task) *ExerciseVersion {
		return &ExerciseVersion{Variants: []Variant{{Tasks: []Task{task}}}}
	}
	require.NoError(t, version(Task{Check: FlagCheck()}).RequireEventKinds())
	require.NoError(t, version(Task{Check: TextCheck("a")}).RequireEventKinds())
	require.NoError(t, version(Task{Check: Check{Reviewed: &ReviewedCheck{}}}).RequireEventKinds())
	for _, task := range []Task{
		{Kind: TaskKindTheory},
		{Check: Check{Answer: &AnswerCheck{Type: AnswerTypeOne}}},
		{Check: Check{Answer: &AnswerCheck{Type: AnswerTypeText, Accept: []string{"a"}}}},
		{Check: Check{Answer: &AnswerCheck{Type: AnswerTypeText, Pattern: "a"}}},
	} {
		require.ErrorIs(t, version(task).RequireEventKinds(), ErrTaskKindNotForEvent.Err())
	}
}
