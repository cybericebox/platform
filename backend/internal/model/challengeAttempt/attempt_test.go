package challengeAttempt_test

import (
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/gofrs/uuid"

	challengeAttempt "github.com/cybericebox/platform/backend/internal/model/challengeAttempt"
)

func TestNew_PreservesReceivedTime(t *testing.T) {
	received := time.Date(2026, 9, 22, 12, 0, 0, 0, time.UTC)
	a, err := challengeAttempt.New(uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), " ICE{x} ", true, received)
	if err != nil || a.ReceivedAt != received || a.Answer != "ICE{x}" {
		t.Fatalf("attempt = %+v, %v", a, err)
	}
}

func TestNewManualDecision_RequiresConcreteReason(t *testing.T) {
	attemptID := uuid.Must(uuid.NewV7())
	actorID := uuid.Must(uuid.NewV7())

	for _, decision := range []challengeAttempt.Decision{challengeAttempt.DecisionRejected, challengeAttempt.DecisionAutomatic} {
		_, err := challengeAttempt.NewManualDecision(attemptID, decision, "   ", actorID, time.Now())
		if !errors.Is(err, challengeAttempt.ErrDecisionReasonRequired.Err()) {
			t.Fatalf("NewManualDecision blank reason error = %v, want ErrDecisionReasonRequired", err)
		}
	}
	// Accepting needs no words.
	accepted, err := challengeAttempt.NewManualDecision(attemptID, challengeAttempt.DecisionAccepted, "   ", actorID, time.Now())
	if err != nil || accepted.Reason != challengeAttempt.NoReason {
		t.Fatalf("accepting without a reason = %+v, %v", accepted, err)
	}
	if _, err = challengeAttempt.NewManualDecision(attemptID, challengeAttempt.DecisionRejected, strings.Repeat("x", challengeAttempt.MaxDecisionReasonRunes+1), actorID, time.Now()); !errors.Is(err, challengeAttempt.ErrDecisionReasonTooLong.Err()) {
		t.Fatalf("a long reason = %v, want ErrDecisionReasonTooLong", err)
	}
}

func TestNewManualDecision_PreservesAcceptanceAndReason(t *testing.T) {
	attemptID := uuid.Must(uuid.NewV7())
	actorID := uuid.Must(uuid.NewV7())
	decidedAt := time.Date(2026, 9, 22, 12, 30, 0, 0, time.UTC)

	d, err := challengeAttempt.NewManualDecision(attemptID, challengeAttempt.DecisionAccepted, "Validated by the organizing team", actorID, decidedAt)
	if err != nil {
		t.Fatalf("NewManualDecision: %v", err)
	}
	if d.AttemptID != attemptID || d.Decision != challengeAttempt.DecisionAccepted || d.Reason != "Validated by the organizing team" || d.DecidedBy != actorID || d.DecidedAt != decidedAt {
		t.Fatalf("decision = %+v", d)
	}
}
