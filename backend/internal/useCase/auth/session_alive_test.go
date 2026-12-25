package auth_test

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/config"
	"github.com/cybericebox/platform/backend/internal/session"
	authUseCase "github.com/cybericebox/platform/backend/internal/useCase/auth"
)

type noRevocations struct{}

func (noRevocations) DatabaseTime(context.Context) (time.Time, error) { return time.Now(), nil }
func (noRevocations) ActiveRevocations(context.Context) ([]session.Revocation, error) {
	return nil, nil
}
func (noRevocations) RevocationsSince(context.Context, time.Time) ([]session.Revocation, error) {
	return nil, nil
}
func (noRevocations) DeleteExpiredRevocations(context.Context) (int64, error) { return 0, nil }

// An open connection outlives the cookie it started with: the person goes on being given newer ones. Only the end of the
// session ends it.
func TestAnOpenConnectionOutlivesItsFirstCookie(t *testing.T) {
	runtime := session.NewRuntime(session.RuntimeConfig{Source: noRevocations{}, StaleAfter: time.Hour})
	require.NoError(t, runtime.Revocations.Load(t.Context()))
	uc := authUseCase.NewAuthUseCase(authUseCase.Dependencies{Sessions: runtime,
		Config: config.AuthConfig{SessionIdleTTL: time.Hour, SessionAbsoluteTTL: 24 * time.Hour}})

	signedIn := time.Now().Add(-3 * time.Hour)
	pass := authUseCase.SessionPass{Ticket: session.NewTicket(uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), signedIn, session.Lifetimes{Idle: time.Hour})}
	require.True(t, pass.Ticket.Expired(time.Now()), "the first cookie is past its expiry")
	require.True(t, uc.SessionAlive(pass))

	old := pass
	old.Ticket.SignedInAt = time.Now().Add(-25 * time.Hour)
	require.False(t, uc.SessionAlive(old), "past the end of the session")

	runtime.Revocations.Add(pass.Ticket.SessionID, time.Now().Add(time.Hour))
	require.False(t, uc.SessionAlive(pass), "signed out")
}
