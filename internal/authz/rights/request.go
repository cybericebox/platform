package rights

import (
	"context"
	"sync"

	"github.com/gofrs/uuid"
)

type memo struct {
	store Store
	mu    sync.Mutex
	read  map[uuid.UUID]Grants
}

// Memo reads the grants of a person once. It serves one request: the route and the checks behind it then answer from
// the same grants. A change of grants is checked inside its own transaction, never through a Memo.
func Memo(store Store) Store { return &memo{store: store, read: map[uuid.UUID]Grants{}} }

func (m *memo) Grants(ctx context.Context, userID uuid.UUID) (Grants, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if g, ok := m.read[userID]; ok {
		return g, nil
	}
	g, err := m.store.Grants(ctx, userID)
	if err != nil {
		return Grants{}, err
	}
	m.read[userID] = g
	return g, nil
}

type checkerKey struct{}

// WithChecker puts the checker of a request on its context.
func WithChecker(ctx context.Context, c *Checker) context.Context {
	return context.WithValue(ctx, checkerKey{}, c)
}

// From returns the checker of the context. A context without one (a job, a test) holds nothing: the second value is
// false and the caller refuses.
func From(ctx context.Context) (*Checker, bool) {
	c, ok := ctx.Value(checkerKey{}).(*Checker)
	return c, ok
}
