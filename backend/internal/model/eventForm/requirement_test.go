package eventFormModel

import (
	"errors"
	"strings"
	"testing"
	"time"

	eventContentModel "github.com/cybericebox/platform/backend/internal/model/eventContent"
)

func TestOnSubmit(t *testing.T) {
	for _, tc := range []struct {
		name   string
		from   State
		review Review
		want   State
		err    error
	}{
		{"no check, pending", StatePending, ReviewAuto, StateAccepted, nil},
		{"no check, returned", StateReturned, ReviewAuto, StateAccepted, nil},
		{"no check, a settled answer is edited and stays", StateAccepted, ReviewAuto, StateAccepted, nil},
		{"no check, waived stays waived", StateWaived, ReviewAuto, StateWaived, nil},
		{"check, pending", StatePending, ReviewOrganiser, StateSubmitted, nil},
		{"check, returned: answered again", StateReturned, ReviewOrganiser, StateSubmitted, nil},
		{"check, waits: not changed", StateSubmitted, ReviewOrganiser, StateSubmitted, ErrRequirementLocked},
		{"check, accepted: not changed", StateAccepted, ReviewOrganiser, StateAccepted, ErrRequirementLocked},
		{"check, waived: not changed", StateWaived, ReviewOrganiser, StateWaived, ErrRequirementLocked},
	} {
		t.Run(tc.name, func(t *testing.T) {
			got, err := OnSubmit(tc.from, tc.review)
			if got != tc.want || !errors.Is(err, tc.err) {
				t.Fatalf("OnSubmit(%s, %s) = %s, %v; want %s, %v", tc.from, tc.review, got, err, tc.want, tc.err)
			}
		})
	}
}

func TestDecisions(t *testing.T) {
	all := []State{StatePending, StateSubmitted, StateAccepted, StateReturned, StateWaived, StateDeclined}
	for _, s := range all {
		_, acceptErr := OnAccept(s)
		_, returnErr := OnReturn(s)
		_, waiveErr := OnWaive(s)
		if (acceptErr == nil) != (s == StateSubmitted) || (returnErr == nil) != (s == StateSubmitted) {
			t.Errorf("%s: accept and return are only for an answer that waits (accept %v, return %v)", s, acceptErr, returnErr)
		}
		open := s == StatePending || s == StateSubmitted || s == StateReturned
		if (waiveErr == nil) != open {
			t.Errorf("%s: waive is for what is still open (err %v)", s, waiveErr)
		}
	}
}

func TestDone(t *testing.T) {
	for _, s := range []State{StateAccepted, StateWaived, StateDeclined} {
		if !s.Done() {
			t.Errorf("%s holds nothing back", s)
		}
	}
	for _, s := range []State{StatePending, StateSubmitted, StateReturned} {
		if s.Done() {
			t.Errorf("%s still holds", s)
		}
	}
}

func TestCleanReason(t *testing.T) {
	if got, err := CleanReason("  not readable \n"); err != nil || got != "not readable" {
		t.Fatalf("got %q, %v", got, err)
	}
	if _, err := CleanReason("   "); !errors.Is(err, ErrRequirementReasonRequired) {
		t.Fatalf("an empty reason: %v", err)
	}
	if _, err := CleanReason(strings.Repeat("я", MaxReasonLength+1)); err == nil {
		t.Fatal("a reason that is too long")
	}
	if _, err := CleanReason(strings.Repeat("я", MaxReasonLength)); err != nil {
		t.Fatalf("the longest reason: %v", err)
	}
}

func TestAssignmentReview(t *testing.T) {
	a := Assignment{Trigger: TriggerManual, Audience: Audience{Kind: AudienceAllParticipants}, Presentation: PresentationTask}
	if err := a.Validate(); err != nil {
		t.Fatalf("no review means no check: %v", err)
	}
	a.Review = ReviewOrganiser
	if err := a.Validate(); err != nil {
		t.Fatal(err)
	}
	a.Review = "robot"
	if err := a.Validate(); err == nil {
		t.Fatal("an unknown review")
	}
}

func TestBlocksNow(t *testing.T) {
	now := time.Date(2026, 12, 22, 12, 0, 0, 0, time.UTC)
	past, future := now.Add(-time.Hour), now.Add(time.Hour)
	for _, tc := range []struct {
		name     string
		enabled  bool
		deadline *time.Time
		after    AfterDeadline
		want     bool
	}{
		{"switched off holds nothing", false, nil, AfterDeadlineMark, false},
		{"no deadline blocks from the start", true, nil, AfterDeadlineMark, true},
		{"a mark blocks from the start, before and after the deadline", true, &future, AfterDeadlineMark, true},
		{"a mark after the deadline still blocks", true, &past, AfterDeadlineMark, true},
		{"blocks at the deadline: not before", true, &future, AfterDeadlineBlock, false},
		{"blocks at the deadline: from it", true, &past, AfterDeadlineBlock, true},
		{"blocks at the deadline: at the very moment", true, &now, AfterDeadlineBlock, true},
		{"switched off, past the deadline", false, &past, AfterDeadlineBlock, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if got := BlocksNow(tc.enabled, tc.deadline, tc.after, now); got != tc.want {
				t.Fatalf("got %v, want %v", got, tc.want)
			}
		})
	}
}

func TestOverdueAndImpact(t *testing.T) {
	now := time.Date(2026, 12, 22, 12, 0, 0, 0, time.UTC)
	past := now.Add(-time.Minute)
	if !Overdue(&past, false, now) || Overdue(&past, true, now) || Overdue(nil, false, now) {
		t.Fatal("overdue is an open delivery past its deadline")
	}
	if err := CheckImpact(3, 3); err != nil {
		t.Fatal(err)
	}
	if err := CheckImpact(3, 4); !errors.Is(err, ErrRequirementImpactChanged) {
		t.Fatalf("a count that changed: %v", err)
	}
}

func TestAssignmentDeadline(t *testing.T) {
	at := time.Now().Add(time.Hour)
	a := Assignment{Trigger: TriggerManual, Audience: Audience{Kind: AudienceAllParticipants}, Presentation: PresentationTask, AfterDeadline: AfterDeadlineBlock}
	if err := a.Validate(); err == nil {
		t.Fatal("blocking at the deadline needs a deadline")
	}
	a.Deadline = &at
	if err := a.Validate(); err != nil {
		t.Fatal(err)
	}
	a.AfterDeadline = "remind"
	if err := a.Validate(); err == nil {
		t.Fatal("remind is not offered")
	}
}

func TestOnlyAQuestionCanBeSensitive(t *testing.T) {
	f := Form{Version: 1, Document: eventContentModel.Document{Blocks: []eventContentModel.Block{{ID: "t", Type: eventContentModel.BlockText, Sensitive: true}}}}
	if err := f.Validate(); err == nil {
		t.Fatal("a heading cannot be sensitive")
	}
}

func TestAnswerCondition(t *testing.T) {
	kyiv := map[string]any{"city": " Kyiv ", "minor": true, "langs": []any{"Go", "Rust"}, "note": ""}
	for _, tc := range []struct {
		name string
		c    AnswerCondition
		want bool
	}{
		{"equals, ignoring case and spaces", AnswerCondition{Key: "city", Op: ConditionEquals, Value: "kyiv"}, true},
		{"equals, another value", AnswerCondition{Key: "city", Op: ConditionEquals, Value: "Lviv"}, false},
		{"equals a yes", AnswerCondition{Key: "minor", Op: ConditionEquals, Value: true}, true},
		{"not equals", AnswerCondition{Key: "city", Op: ConditionNotEquals, Value: "Lviv"}, true},
		{"not answered meets not equals", AnswerCondition{Key: "school", Op: ConditionNotEquals, Value: "No. 5"}, true},
		{"not answered does not meet equals", AnswerCondition{Key: "school", Op: ConditionEquals, Value: "No. 5"}, false},
		{"present", AnswerCondition{Key: "city", Op: ConditionPresent}, true},
		{"an empty answer is not present", AnswerCondition{Key: "note", Op: ConditionPresent}, false},
		{"absent", AnswerCondition{Key: "note", Op: ConditionPresent, Value: false}, true},
		{"any of a list", AnswerCondition{Key: "langs", Op: ConditionAny, Values: []string{"Rust", "C"}}, true},
		{"any of a list, none", AnswerCondition{Key: "langs", Op: ConditionAny, Values: []string{"C"}}, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if got := tc.c.Matches(kyiv); got != tc.want {
				t.Fatalf("got %v, want %v", got, tc.want)
			}
		})
	}
	if err := (AnswerCondition{Key: "x", Op: "like"}).Validate(); err == nil {
		t.Fatal("an unknown operator")
	}
	a := Assignment{Trigger: TriggerAfterApproval, Audience: Audience{Kind: AudienceByAnswer}, Presentation: PresentationTask}
	if err := a.Validate(); err == nil {
		t.Fatal("by answer needs a condition")
	}
	a.Audience.Answer = &AnswerCondition{Key: "minor", Op: ConditionEquals, Value: true}
	a.Subject = SubjectTeam
	if err := a.Validate(); err != nil {
		t.Fatal(err)
	}
	a.Subject = "club"
	if err := a.Validate(); err == nil {
		t.Fatal("an unknown subject")
	}
}
