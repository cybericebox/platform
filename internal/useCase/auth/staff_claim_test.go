package auth

import (
	"context"
	"errors"
	"testing"

	"github.com/gofrs/uuid"
)

type claimer struct {
	called []uuid.UUID
	err    error
}

func (c *claimer) ClaimInvitations(_ context.Context, id uuid.UUID) error {
	c.called = append(c.called, id)
	return c.err
}

// The claim of staff invitations runs for the person who signs in, and a failure of it never fails the sign-in.
func TestClaimStaffInvitationsNeverFailsTheSignIn(t *testing.T) {
	id := uuid.Must(uuid.NewV4())
	(&AuthUseCase{}).claimStaffInvitations(context.Background(), id) // not wired: nothing happens
	c := &claimer{err: errors.New("database down")}
	u := &AuthUseCase{staffInvitations: c}
	u.claimStaffInvitations(context.Background(), id)
	if len(c.called) != 1 || c.called[0] != id {
		t.Fatalf("the claim was asked for %v, want [%s]", c.called, id)
	}
}
