package eventFormModel

import (
	"errors"
	"strings"
	"testing"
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
