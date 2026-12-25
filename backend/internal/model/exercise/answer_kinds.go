package exerciseModel

import (
	"regexp"
	"regexp/syntax"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/gofrs/uuid"
)

// Limits of the answer kinds that list what is right.
const (
	MaxAcceptedSpellings = 20
	MaxPatternRunes      = 256
	maxPatternProgram    = 1000
	MinChoices           = 2
	MaxChoices           = 10
	MaxMatchRightItems   = 12
	MaxOptionRunes       = 500
	MaxMatchItemRunes    = 200
)

// Pinned reports whether an instance of the task gets a value of its own, drawn from Values: a flag, or a text compared
// with one value per instance. The other kinds are judged by what the answer lists.
func (a AnswerCheck) Pinned() bool {
	return a.Type == AnswerTypeFlag || a.Type == AnswerTypeText && len(a.Accept) == 0 && a.Pattern == ""
}

// CompileAnswerPattern compiles the regular expression of a text answer so that it must match the whole answer. It is
// RE2 (linear time); the size of the compiled program is bounded as well.
func CompileAnswerPattern(pattern string, ignoreCase bool) (*regexp.Regexp, bool) {
	if pattern == "" || utf8.RuneCountInString(pattern) > MaxPatternRunes || strings.Contains(pattern, "{{") {
		return nil, false
	}
	flags := "(?s)"
	if ignoreCase {
		flags = "(?si)"
	}
	// The pattern is parsed alone first: a stray parenthesis must not pair with the ones that anchor it.
	if _, err := syntax.Parse(pattern, syntax.Perl); err != nil {
		return nil, false
	}
	full := flags + `^(?:` + pattern + `)$`
	parsed, err := syntax.Parse(full, syntax.Perl)
	if err != nil {
		return nil, false
	}
	program, err := syntax.Compile(parsed.Simplify())
	if err != nil || len(program.Inst) > maxPatternProgram {
		return nil, false
	}
	compiled, err := regexp.Compile(full)
	// A pattern that takes the empty answer takes anything typed by mistake too.
	if err != nil || compiled.MatchString("") {
		return nil, false
	}
	return compiled, true
}

// keyFields names the first field of the answer that its type does not take, or "".
func keyFields(a AnswerCheck) string {
	typed := a.Type == AnswerTypeFlag || a.Type == AnswerTypeText
	switch {
	case !typed && len(a.Values) > 0:
		return "values"
	case !typed && a.InputHint != "":
		return "input_hint"
	case a.Type != AnswerTypeText && len(a.Accept) > 0:
		return "accept"
	case a.Type != AnswerTypeText && a.Pattern != "":
		return "pattern"
	case a.Type != AnswerTypeText && a.IgnoreCase:
		return "ignore_case"
	case a.Type != AnswerTypeText && a.Trim != nil:
		return "trim"
	case a.Type != AnswerTypeOne && a.Type != AnswerTypeMany && len(a.Options) > 0:
		return "options"
	case a.Type != AnswerTypeMatch && len(a.Pairs) > 0:
		return "pairs"
	case a.Type != AnswerTypeMatch && len(a.Distractors) > 0:
		return "distractors"
	}
	return ""
}

// itemIDs holds the ids of one answer: no two items share one (an id shared by the halves of a pair would give the
// pairing away). An item not saved yet has none.
type itemIDs map[uuid.UUID]struct{}

func (s itemIDs) take(id uuid.UUID) bool {
	if id == uuid.Nil {
		return true
	}
	if _, used := s[id]; used {
		return false
	}
	s[id] = struct{}{}
	return true
}

// texts holds the texts of one column: none blank, too long or repeated.
type texts map[string]struct{}

func (s texts) take(text string, limit int) bool {
	key := strings.ToLower(strings.TrimSpace(text))
	if key == "" || utf8.RuneCountInString(text) > limit || strings.ContainsFunc(text, isForbiddenControl) {
		return false
	}
	if _, used := s[key]; used {
		return false
	}
	s[key] = struct{}{}
	return true
}

func isForbiddenControl(r rune) bool { return unicode.IsControl(r) && r != '\n' && r != '\t' }

// validListedShape checks a text answer that lists its right spellings, and the choice kinds.
func validListedShape(a AnswerCheck) string {
	switch a.Type {
	case AnswerTypeText:
		if len(a.Values) > 0 {
			return "values" // either one value per instance, or the list of what is right
		}
		if len(a.Accept) > MaxAcceptedSpellings {
			return "accept"
		}
		seen := map[string]struct{}{}
		for _, spelling := range a.Accept {
			key := spelling
			if a.TrimEffective() {
				key = strings.TrimSpace(key)
			}
			if a.IgnoreCase {
				key = strings.ToLower(key)
			}
			_, used := seen[key]
			if used || strings.TrimSpace(spelling) == "" || utf8.RuneCountInString(spelling) > MaxTextAnswerRunes ||
				strings.ContainsFunc(spelling, unicode.IsControl) || strings.Contains(spelling, "{{") {
				return "accept"
			}
			seen[key] = struct{}{}
		}
		if a.Pattern != "" {
			if _, ok := CompileAnswerPattern(a.Pattern, a.IgnoreCase); !ok {
				return "pattern"
			}
		}
	case AnswerTypeOne, AnswerTypeMany:
		if len(a.Options) < MinChoices || len(a.Options) > MaxChoices {
			return "options"
		}
		ids, seen, right := itemIDs{}, texts{}, 0
		for i, option := range a.Options {
			if !ids.take(option.ID) || !seen.take(option.Text, MaxOptionRunes) {
				return "options[" + strconv.Itoa(i+1) + "]"
			}
			if option.Correct {
				right++
			}
		}
		if a.Type == AnswerTypeOne && right != 1 || a.Type == AnswerTypeMany && (right < 1 || right == len(a.Options)) {
			return "options"
		}
	case AnswerTypeMatch:
		if len(a.Pairs) < MinChoices || len(a.Pairs) > MaxChoices {
			return "pairs"
		}
		if len(a.Pairs)+len(a.Distractors) > MaxMatchRightItems {
			return "distractors"
		}
		ids, left, right := itemIDs{}, texts{}, texts{}
		for i, pair := range a.Pairs {
			if !ids.take(pair.LeftID) || !ids.take(pair.RightID) || !left.take(pair.Left, MaxMatchItemRunes) ||
				!right.take(pair.Right, MaxMatchItemRunes) {
				return "pairs[" + strconv.Itoa(i+1) + "]"
			}
		}
		for i, item := range a.Distractors {
			if !ids.take(item.ID) || !right.take(item.Text, MaxMatchItemRunes) {
				return "distractors[" + strconv.Itoa(i+1) + "]"
			}
		}
	}
	return ""
}
