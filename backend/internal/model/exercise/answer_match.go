package exerciseModel

import (
	"strings"

	"github.com/cybericebox/platform/backend/internal/model/challengeAttempt"
)

// MatchesListed reports whether what was typed is right for a text answer that lists it: one of the accepted spellings,
// or the whole text matching the pattern. The editor's tester and the judging of an answer share it.
func (a AnswerCheck) MatchesListed(typed string) bool {
	trim := a.TrimEffective()
	for _, spelling := range a.Accept {
		if challengeAttempt.AnswerMatches(spelling, typed, a.IgnoreCase, trim) {
			return true
		}
	}
	if trim {
		typed = strings.TrimSpace(typed)
	}
	compiled, ok := CompileAnswerPattern(a.Pattern, a.IgnoreCase)
	return ok && compiled.MatchString(typed)
}

// TryTextAnswer checks one typed answer against spellings and a pattern that are not saved yet, within the limits a saved
// task has. The error names the wrong key as at a save.
func TryTextAnswer(a AnswerCheck, typed string) (bool, error) {
	a.Type, a.Values = AnswerTypeText, nil
	field := validListedShape(a)
	if field == "" && len(a.Accept) == 0 && a.Pattern == "" {
		field = "accept"
	}
	if field != "" {
		return false, ErrAnswerInvalid.WithPublicContext("field", "check.answer."+field).Err()
	}
	if err := challengeAttempt.CheckAnswerLength(typed, true); err != nil {
		return false, err
	}
	return a.MatchesListed(typed), nil
}
