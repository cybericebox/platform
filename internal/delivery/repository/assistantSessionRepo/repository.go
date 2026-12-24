// Package assistantSessionRepo remembers where cyber-brain serves each chat session.
package assistantSessionRepo

import (
	"context"
	"time"

	"github.com/cybericebox/backend/internal/delivery/repository/postgres"
	repositoryTools "github.com/cybericebox/backend/internal/delivery/repository/tools"
)

type Queries interface {
	GetAssistantSessionEndpoint(context.Context, string) (string, error)
	CreateAssistantSession(context.Context, postgres.CreateAssistantSessionParams) error
}

type Repository struct{ q Queries }

func New(q Queries) *Repository { return &Repository{q: q} }

// Endpoint is host:port of the session; found is false when the session is not known.
func (r *Repository) Endpoint(ctx context.Context, session string) (endpoint string, found bool, err error) {
	endpoint, err = r.q.GetAssistantSessionEndpoint(ctx, session)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return "", false, nil
		}
		return "", false, err
	}
	return endpoint, true, nil
}

// Create remembers the session and forgets those opened before expiredBefore.
func (r *Repository) Create(ctx context.Context, session, endpoint string, at, expiredBefore time.Time) error {
	return r.q.CreateAssistantSession(ctx, postgres.CreateAssistantSessionParams{SessionID: session, Endpoint: endpoint, CreatedAt: at, ExpiredBefore: expiredBefore})
}
