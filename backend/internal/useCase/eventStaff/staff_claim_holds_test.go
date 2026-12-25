package eventStaff_test

import (
	"context"
	"sync"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	"github.com/cybericebox/platform/backend/internal/useCase/eventStaff"
	"github.com/cybericebox/platform/backend/pkg/email"
)

// Cases of the hostile review that the rules already held against: they stay as proof.

// slowMail takes its time to deliver, like a real SMTP server, and counts the letters that left.
type slowMail struct {
	mu    sync.Mutex
	delay time.Duration
	sent  int
}

func (m *slowMail) Deliver(_ context.Context, _ *uuid.UUID, _ email.Message) error {
	time.Sleep(m.delay)
	m.mu.Lock()
	defer m.mu.Unlock()
	m.sent++
	return nil
}

func (f *fixture) withLetters(mail eventStaff.Mailer, pause time.Duration, maxOpen int) *eventStaff.Staff {
	return eventStaff.New(eventStaff.Dependencies{
		Repo: f.db.Queries, UoW: postgres.NewUnitOfWorker[eventStaff.Repository](postgres.NewUoWFactory(f.db.Pool)),
		Rights: f.rights, Old: f.old, Mail: mail, EventDomain: "events.test", InvitationPause: pause, MaxOpenInvitations: maxOpen,
	})
}

// The pause before a second letter to one address does not hold for two requests at the same moment: the first one commits
// the invitation (mailed_at is still empty) and releases the lock, the letter is sent after the commit, the second request reads
// "never mailed" and sends again. Expected: one letter.
func TestInvite_TwoLettersAtOnceToOneAddressAreOne(t *testing.T) {
	f := newFixture(t)
	mail := &slowMail{delay: 400 * time.Millisecond}
	uc := f.withLetters(mail, 10*time.Minute, 0)
	var wg sync.WaitGroup
	for i := 0; i < 2; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, _ = uc.GrantStaff(f.as(f.owner), f.event.ID, eventStaff.GrantInput{Email: "victim@x.test", Role: rights.RoleEventJury})
		}()
		time.Sleep(100 * time.Millisecond)
	}
	wg.Wait()
	require.Equal(t, 1, mail.sent, "two letters left for one address inside the pause")
}

// The owner is never given another role (ErrOwnerProtected), but an invitation for an address that later becomes the owner's
// address is claimed without that check.
func TestClaim_TheOwnerIsNotGivenAnotherRoleByAnInvitation(t *testing.T) {
	f := newFixture(t)
	manager := f.user("manager@x.test", "active", "user")
	f.grantRow(f.event.ID, manager, "event_manager", nil)
	require.NoError(t, f.give(f.as(manager), "late@x.test", rights.RoleEventManager, nil))
	f.exec(`UPDATE users SET email = 'late@x.test' WHERE id = $1`, f.owner)
	require.NoError(t, f.uc.ClaimInvitations(context.Background(), f.owner))
	require.Equal(t, 0, f.scalar(`SELECT count(*) FROM event_access_grants WHERE event_id = $1 AND subject_id = $2 AND role_key = 'event_manager'`, f.event.ID, f.owner),
		"the owner was given a second role by an invitation")
}
