// Package assistantSessionRepo remembers where cyber-brain serves each chat session and whose session it is.
package assistantSessionRepo

import (
	"context"
	"errors"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	repositoryTools "github.com/cybericebox/platform/backend/internal/delivery/repository/tools"
)

type Queries interface {
	GetAssistantSessionEndpoint(context.Context, postgres.GetAssistantSessionEndpointParams) (string, error)
	CreateAssistantSession(context.Context, postgres.CreateAssistantSessionParams) (int64, error)
}

type Repository struct{ q Queries }

func New(q Queries) *Repository { return &Repository{q: q} }

// errForeignSession: the brain gave a session id that is another author's.
var errForeignSession = errors.New("the session id belongs to another author")

// Endpoint is host:port of the author's session; found is false when they have no such session.
func (r *Repository) Endpoint(ctx context.Context, author uuid.UUID, session string) (endpoint string, found bool, err error) {
	endpoint, err = r.q.GetAssistantSessionEndpoint(ctx, postgres.GetAssistantSessionEndpointParams{SessionID: session, UserID: author})
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return "", false, nil
		}
		return "", false, err
	}
	return endpoint, true, nil
}

// Create remembers the session of the author and forgets those opened before expiredBefore.
func (r *Repository) Create(ctx context.Context, author uuid.UUID, session, endpoint string, at, expiredBefore time.Time) error {
	written, err := r.q.CreateAssistantSession(ctx, postgres.CreateAssistantSessionParams{SessionID: session, UserID: author, Endpoint: endpoint, CreatedAt: at, ExpiredBefore: expiredBefore})
	if err != nil {
		return err
	}
	if written == 0 {
		return errForeignSession
	}
	return nil
}
