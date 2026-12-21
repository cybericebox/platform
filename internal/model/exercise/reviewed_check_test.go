package exerciseModel

import (
	"errors"
	"strings"
	"testing"

	"github.com/gofrs/uuid"
)

func reviewedTask(check Check) Task {
	return Task{ID: uuid.Must(uuid.NewV7()), Name: "report", Key: "report", Difficulty: DifficultyEasy, Check: check}
}

func TestCheckKindCountsReviewed(t *testing.T) {
	for _, tc := range []struct {
		name  string
		check Check
		kind  string
	}{
		{"none", Check{}, ""},
		{"answer", FlagCheck("ICE{a}"), "answer"},
		{"state", Check{State: &StateCheck{}}, "state"},
		{"reviewed", Check{Reviewed: &ReviewedCheck{}}, "reviewed"},
		{"answer and reviewed", Check{Answer: &AnswerCheck{Type: AnswerTypeText}, Reviewed: &ReviewedCheck{}}, ""},
		{"state and reviewed", Check{State: &StateCheck{}, Reviewed: &ReviewedCheck{}}, ""},
	} {
		if got := tc.check.Kind(); got != tc.kind {
			t.Errorf("%s: Kind = %q, want %q", tc.name, got, tc.kind)
		}
	}
	if !(Check{Reviewed: &ReviewedCheck{}}).IsReviewed() || (Check{}).IsReviewed() {
		t.Fatal("IsReviewed must follow the reviewed pointer")
	}
}

func TestReviewedCheckValidation(t *testing.T) {
	variant := func(check Check) Variant { return Variant{Tasks: []Task{reviewedTask(check)}} }
	if err := variant(Check{Reviewed: &ReviewedCheck{AcceptAutomatically: true, InputHint: "the hash of the recording"}}).ValidateDocument(); err != nil {
		t.Fatalf("a reviewed task is valid: %v", err)
	}
	if err := variant(Check{Reviewed: &ReviewedCheck{}}).RequireChecks(); err != nil {
		t.Fatalf("a reviewed task satisfies the publish rule: %v", err)
	}
	both := variant(Check{Answer: &AnswerCheck{Type: AnswerTypeText, Values: []string{"x"}}, Reviewed: &ReviewedCheck{}})
	if err := both.ValidateDocument(); !errors.Is(err, ErrTaskCheckInvalid.Err()) {
		t.Fatalf("two kinds of check = %v, want ErrTaskCheckInvalid", err)
	}
	long := variant(Check{Reviewed: &ReviewedCheck{InputHint: strings.Repeat("a", MaxInputHintRunes+1)}})
	if err := long.ValidateDocument(); !errors.Is(err, ErrAnswerInvalid.Err()) {
		t.Fatalf("a long hint = %v, want ErrAnswerInvalid", err)
	}
}

func TestReviewedTaskIsNotAnAnswerTask(t *testing.T) {
	// A reviewed task has no value to pin or to name in {{task.<key>}}: it is not among the tasks answered by a value.
	v := Variant{Tasks: []Task{reviewedTask(Check{Reviewed: &ReviewedCheck{}}), reviewedTask(FlagCheck("ICE{a}"))}}
	v.Tasks[1].Key = "flag"
	if got := v.AnswerTasks(); len(got) != 1 || got[0].Key != "flag" {
		t.Fatalf("AnswerTasks = %+v, want only the flag task", got)
	}
	if got := v.StateTasks(); len(got) != 0 {
		t.Fatalf("StateTasks = %+v, a reviewed task is not a state task", got)
	}
}

func TestChecksAcrossVariantsKeepTheKind(t *testing.T) {
	a := Variant{Tasks: []Task{reviewedTask(Check{Reviewed: &ReviewedCheck{}})}}
	b := Variant{Tasks: []Task{reviewedTask(FlagCheck("ICE{a}"))}}
	if err := validateChecksAcross([]Variant{a, b}); err == nil {
		t.Fatal("variants must not mix a reviewed task with an answer task")
	}
}
