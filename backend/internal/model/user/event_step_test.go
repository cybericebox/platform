package userModel_test

import (
	"errors"
	"testing"
	"time"

	"github.com/gofrs/uuid"

	authModel "github.com/cybericebox/platform/backend/internal/model/auth"
	userModel "github.com/cybericebox/platform/backend/internal/model/user"
)

func TestEventStep(t *testing.T) {
	both := []string{"terms", "privacy"}
	now := time.Now()
	u := userModel.NewIncompleteUser(uuid.Must(uuid.NewV7()), "a@example.test", now)
	if !u.EventStepRequired(both) || !u.EventStepRequired(nil) {
		t.Fatal("an unnamed account has the step ahead")
	}
	if err := u.CompleteEventStep("", "Lee", both, both, now); !errors.Is(err, userModel.ErrUserNameRequired.Err()) {
		t.Fatalf("no first name: %v", err)
	}
	if err := u.CompleteEventStep("Ann", "Lee", []string{"terms"}, both, now); !errors.Is(err, authModel.ErrTosNotAccepted.Err()) {
		t.Fatalf("one document: %v", err)
	}
	if u.TosAcceptedAt != nil || u.FirstName != "" {
		t.Fatal("a refusal changes nothing")
	}
	if err := u.CompleteEventStep("Ann", "Lee", []string{"privacy", "terms"}, both, now); err != nil {
		t.Fatal(err)
	}
	if u.EventStepRequired(both) || !u.IsIncomplete() || u.EmailConfirmed || u.HashedPassword != "" || !u.TosAcceptedAt.Equal(now) || len(u.LegalDocuments) != 2 {
		t.Fatalf("after the step: %+v", u)
	}
	// A name that is there stays; accepted documents are not asked twice.
	later := now.Add(time.Hour)
	if err := u.CompleteEventStep("Other", "Name", nil, both, later); err != nil || u.FirstName != "Ann" || !u.TosAcceptedAt.Equal(now) {
		t.Fatalf("again: %v %+v", err, u)
	}
	// The set-up finishes afterwards as for anybody, and keeps the name it is given.
	if err := u.CompleteSetup("Ann", "Lee", "hash", both, both, func() (bool, error) { return false, nil }, later); err != nil || u.IsIncomplete() || len(u.LegalDocuments) != 2 {
		t.Fatalf("set-up: %v %+v", err, u)
	}
	if err := u.CompleteEventStep("Ann", "Lee", both, both, later); !errors.Is(err, authModel.ErrSetupAlreadyComplete.Err()) {
		t.Fatalf("finished account: %v", err)
	}
}
