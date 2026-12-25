package challengeAttempt_test

import (
	"errors"
	"strings"
	"testing"

	"github.com/cybericebox/platform/backend/internal/model/challengeAttempt"
)

func TestAnswerLimitByKind(t *testing.T) {
	flag, text := challengeAttempt.MaxAnswerBytes, challengeAttempt.MaxTextAnswerBytes
	if flag != 512 || text != 8192 {
		t.Fatalf("defaults = %d / %d, want 512 / 8192", flag, text)
	}
	if challengeAttempt.AnswerLimit(false) != flag || challengeAttempt.AnswerLimit(true) != text {
		t.Fatal("the limit does not follow the kind of the answer")
	}
	for _, tc := range []struct {
		name string
		size int
		text bool
		ok   bool
	}{
		{"flag at the limit", flag, false, true},
		{"flag over the limit", flag + 1, false, false},
		{"text over the flag limit", flag + 1, true, true},
		{"text at the limit", text, true, true},
		{"text over the limit", text + 1, true, false},
	} {
		err := challengeAttempt.CheckAnswerLength(strings.Repeat("x", tc.size), tc.text)
		if tc.ok != (err == nil) || (err != nil && !errors.Is(err, challengeAttempt.ErrAnswerTooLong.Err())) {
			t.Fatalf("%s: err = %v", tc.name, err)
		}
	}
}
