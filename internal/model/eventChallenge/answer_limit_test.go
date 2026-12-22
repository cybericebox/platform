package eventChallengeModel

import (
	"encoding/json"
	"testing"

	"github.com/cybericebox/backend/internal/model/challengeAttempt"
)

func TestAnswerMaxBytesByQuestion(t *testing.T) {
	for _, tc := range []struct {
		name     string
		snapshot string
		want     int
	}{
		{"no answer block is a flag", `{}`, challengeAttempt.MaxAnswerBytes},
		{"flag", `{"answer":{"type":"flag"}}`, challengeAttempt.MaxAnswerBytes},
		{"text", `{"answer":{"type":"text"}}`, challengeAttempt.MaxTextAnswerBytes},
		{"not json", `x`, challengeAttempt.MaxAnswerBytes},
	} {
		if got := AnswerMaxBytes(json.RawMessage(tc.snapshot)); got != tc.want {
			t.Fatalf("%s: AnswerMaxBytes = %d, want %d", tc.name, got, tc.want)
		}
	}
	for _, accept := range []bool{false, true} {
		snapshot, err := SnapshotForTask(reviewedTask(accept))
		if err != nil {
			t.Fatal(err)
		}
		if got := AnswerMaxBytes(snapshot); got != challengeAttempt.MaxTextAnswerBytes {
			t.Fatalf("reviewed (auto=%v): AnswerMaxBytes = %d", accept, got)
		}
	}
}
