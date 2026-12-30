package eventFormModel

import (
	"errors"
	"fmt"
	"math"
	"net/mail"
	"net/url"
	"reflect"
	"regexp"
	"strconv"
	"strings"
	"unicode/utf8"

	eventContentModel "github.com/cybericebox/platform/backend/internal/model/eventContent"
)

// Kinds of answer checks and their rules.
const (
	CheckText    = "text"    // contains, not_contains, email, url, phone
	CheckNumber  = "number"  // integer, gt, lt, between, range
	CheckLength  = "length"  // min, max
	CheckPattern = "pattern" // matches, not_matches (the whole answer)
	CheckCount   = "count"   // at_least, at_most, exactly

	LookRadio = "radio"
	LookScale = "scale"
)

// Limits of what an organiser may set. MaxPatternAnswerBytes bounds the answer a pattern reads.
const (
	MaxPatternBytes       = 300
	MaxCheckTextRunes     = 200
	MaxScaleLabelRunes    = 60
	MaxScale              = 10
	MaxPatternAnswerBytes = 4 << 10
)

var (
	phonePattern = regexp.MustCompile(`^\+?[0-9 ()\-.]+$`)
	digits       = regexp.MustCompile(`[0-9]`)
)

// CheckFailedError says an answer does not pass the check of its question.
type CheckFailedError struct{ Key, Message string }

func (e *CheckFailedError) Error() string {
	if e.Message != "" {
		return fmt.Sprintf("field %q: %s", e.Key, e.Message)
	}
	return fmt.Sprintf("field %q does not pass its check", e.Key)
}

// validateCheck refuses, when the editor saves, a check or a look that could never work.
func validateCheck(block eventContentModel.Block) error {
	if err := validateLook(block); err != nil {
		return err
	}
	check := block.Check
	if check == nil {
		return nil
	}
	bad := func(reason string) error { return fmt.Errorf("field %q: the answer check %s", block.Key, reason) }
	if utf8.RuneCountInString(check.Message) > MaxCheckTextRunes {
		return bad("has a too long message")
	}
	for _, bound := range []*float64{check.Min, check.Max} {
		if bound != nil && (math.IsNaN(*bound) || math.IsInf(*bound, 0)) {
			return bad("has a bound that is not a number")
		}
	}
	whole := func(bound *float64) bool { return bound != nil && *bound >= 0 && *bound == math.Trunc(*bound) }
	ordered := check.Min == nil || check.Max == nil || *check.Min <= *check.Max
	fits := false
	switch check.Type {
	case CheckText:
		fits = block.Input == "text"
		switch check.Op {
		case "email", "url", "phone":
		case "contains", "not_contains":
			if check.Value == "" || utf8.RuneCountInString(check.Value) > MaxCheckTextRunes {
				return bad("needs a text to look for")
			}
		default:
			return bad("has an unknown rule")
		}
	case CheckNumber:
		switch check.Op {
		case "integer":
			fits = block.Input == "text"
		case "gt":
			fits = block.Input == "text"
			if check.Min == nil {
				return bad("needs a number")
			}
		case "lt":
			fits = block.Input == "text"
			if check.Max == nil {
				return bad("needs a number")
			}
		case "between":
			fits = block.Input == "text"
			if check.Min == nil || check.Max == nil || !ordered {
				return bad("needs two numbers in order")
			}
		case "range":
			fits = block.Input == "number" && block.Look != LookScale
			if !ordered || check.Min == nil && check.Max == nil && !check.Integer {
				return bad("needs a limit")
			}
		default:
			return bad("has an unknown rule")
		}
	case CheckLength:
		fits = block.Input == "text" || block.Input == "long_text"
		if check.Op == "min" && !whole(check.Min) || check.Op == "max" && !whole(check.Max) || check.Op != "min" && check.Op != "max" {
			return bad("needs a length")
		}
	case CheckPattern:
		fits = block.Input == "text" || block.Input == "long_text"
		if check.Op != "matches" && check.Op != "not_matches" {
			return bad("has an unknown rule")
		}
		if check.Value == "" || len(check.Value) > MaxPatternBytes {
			return bad("needs a pattern of at most 300 bytes")
		}
		if _, err := compilePattern(check.Value); err != nil {
			return bad("has a pattern that cannot be read")
		}
	case CheckCount:
		fits = block.Input == "multi_select"
		if check.Op != "at_least" && check.Op != "at_most" && check.Op != "exactly" {
			return bad("has an unknown rule")
		}
		if !whole(check.Min) || *check.Min < 1 || int(*check.Min) > len(block.Options) {
			return bad("needs a count from 1 to the number of options")
		}
	default:
		return bad("is unknown")
	}
	if !fits {
		return bad("does not fit the answer type")
	}
	return nil
}

func validateLook(block eventContentModel.Block) error {
	switch block.Look {
	case "":
	case LookRadio:
		if block.Input != "select" {
			return fmt.Errorf("field %q: only a one-of-options question can be buttons", block.Key)
		}
	case LookScale:
		if block.Input != "number" || block.ScaleMax < 2 || block.ScaleMax > MaxScale {
			return fmt.Errorf("field %q: a scale is a number from 1 to %d at most", block.Key, MaxScale)
		}
		if utf8.RuneCountInString(block.LowLabel) > MaxScaleLabelRunes || utf8.RuneCountInString(block.HighLabel) > MaxScaleLabelRunes {
			return errors.New("a scale label is too long")
		}
		return nil
	default:
		return fmt.Errorf("field %q has an unknown look", block.Key)
	}
	if block.ScaleMax != 0 || block.LowLabel != "" || block.HighLabel != "" {
		return fmt.Errorf("field %q: only a scale has ends", block.Key)
	}
	return nil
}

func compilePattern(pattern string) (*regexp.Regexp, error) {
	if _, err := regexp.Compile(pattern); err != nil {
		return nil, err
	}
	return regexp.Compile(`^(?:` + pattern + `)$`)
}

// CheckAnswers holds the answers of the questions the person sees to their checks. An answer equal to the stored one is
// not looked at again: what was accepted before a check appeared stays until it is edited.
func (f Form) CheckAnswers(answers, stored map[string]any) error {
	values := make(map[string]any, len(answers))
	fields := make(map[string]eventContentModel.Block)
	for _, block := range f.Document.Blocks {
		if block.Type != eventContentModel.BlockField {
			continue
		}
		fields[block.Key] = block
		shown, err := visible(block.Condition, fields, values)
		if err != nil {
			return err
		}
		if !shown {
			continue
		}
		value, submitted := answers[block.Key]
		if !submitted {
			if block.Input == "checkbox" {
				values[block.Key] = false
			}
			continue
		}
		values[block.Key] = value
		if err := checkChanged(block, value, stored); err != nil {
			return err
		}
	}
	return nil
}

// CheckValues is CheckAnswers for values that are not a whole submission (an import, the fields organisers fill):
// conditions are not looked at.
func (f Form) CheckValues(answers, stored map[string]any) error {
	for _, block := range f.Document.Blocks {
		if value, ok := answers[block.Key]; ok && block.Type == eventContentModel.BlockField {
			if err := checkChanged(block, value, stored); err != nil {
				return err
			}
		}
	}
	return nil
}

func checkChanged(block eventContentModel.Block, value any, stored map[string]any) error {
	if empty(value) || emptyList(value) {
		return nil // required is a rule of its own
	}
	if before, had := stored[block.Key]; had && reflect.DeepEqual(before, value) {
		return nil
	}
	if passes(block, value) {
		return nil
	}
	message := ""
	if block.Check != nil {
		message = block.Check.Message
	}
	return &CheckFailedError{Key: block.Key, Message: message}
}

func emptyList(value any) bool {
	list, ok := value.([]any)
	return ok && len(list) == 0
}

func passes(block eventContentModel.Block, value any) bool {
	if block.Look == LookScale {
		number, ok := numberOf(value)
		return ok && number == math.Trunc(number) && number >= 1 && number <= float64(block.ScaleMax)
	}
	check := block.Check
	if check == nil {
		return true
	}
	within := func(n float64, lower, upper *float64) bool {
		return (lower == nil || n >= *lower) && (upper == nil || n <= *upper)
	}
	switch check.Type {
	case CheckCount:
		list, ok := value.([]any)
		if !ok || check.Min == nil {
			return false
		}
		n, want := float64(len(list)), *check.Min
		return check.Op == "at_least" && n >= want || check.Op == "at_most" && n <= want || check.Op == "exactly" && n == want
	case CheckNumber:
		if check.Op == "range" {
			n, ok := numberOf(value)
			return ok && (!check.Integer || n == math.Trunc(n)) && within(n, check.Min, check.Max)
		}
	}
	text, ok := value.(string)
	if !ok {
		return false
	}
	switch check.Type {
	case CheckText:
		trimmed := strings.TrimSpace(text)
		switch check.Op {
		case "contains":
			return strings.Contains(text, check.Value)
		case "not_contains":
			return !strings.Contains(text, check.Value)
		case "email":
			address, err := mail.ParseAddress(trimmed)
			if err != nil || address.Address != trimmed {
				return false
			}
			domain := trimmed[strings.LastIndex(trimmed, "@")+1:]
			return strings.Contains(domain, ".") && !strings.HasSuffix(domain, ".")
		case "url":
			link, err := url.Parse(trimmed)
			return err == nil && (link.Scheme == "http" || link.Scheme == "https") && strings.Contains(link.Hostname(), ".") && !strings.ContainsAny(trimmed, " \t\n")
		case "phone":
			count := len(digits.FindAllString(trimmed, -1))
			return phonePattern.MatchString(trimmed) && count >= 7 && count <= 15
		}
	case CheckNumber:
		n, err := strconv.ParseFloat(strings.Replace(strings.TrimSpace(text), ",", ".", 1), 64)
		if err != nil || math.IsNaN(n) || math.IsInf(n, 0) {
			return false
		}
		switch check.Op {
		case "integer":
			return n == math.Trunc(n)
		case "gt":
			return check.Min != nil && n > *check.Min
		case "lt":
			return check.Max != nil && n < *check.Max
		case "between":
			return within(n, check.Min, check.Max)
		}
	case CheckLength:
		n := float64(utf8.RuneCountInString(text))
		if check.Op == "min" {
			return within(n, check.Min, nil)
		}
		return within(n, nil, check.Max)
	case CheckPattern:
		if len(text) > MaxPatternAnswerBytes {
			return false
		}
		expression, err := compilePattern(check.Value)
		if err != nil {
			return true // the editor refuses such a pattern; never lock people out of a stored form
		}
		return expression.MatchString(text) == (check.Op == "matches")
	}
	return false
}

func numberOf(value any) (float64, bool) {
	switch number := value.(type) {
	case float64:
		return number, true
	case float32:
		return float64(number), true
	case int:
		return float64(number), true
	case int32:
		return float64(number), true
	case int64:
		return float64(number), true
	}
	return 0, false
}
