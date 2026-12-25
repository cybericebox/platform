package rights

import (
	"context"
	"sync"
	"time"

	"github.com/gofrs/uuid"
)

// memoAge is how long a request answers from the grants it read: a stream that checks its caller again sees a
// revocation after it.
const memoAge = 2 * time.Second

type remembered struct {
	grants Grants
	at     time.Time
}

type memo struct {
	store Store
	mu    sync.Mutex
	read  map[uuid.UUID]remembered
}

// Memo reads the grants of a person once for the checks of one request: the route and the checks behind it then answer
// from the same grants. A change of grants is checked inside its own transaction, never through a Memo.
func Memo(store Store) Store { return &memo{store: store, read: map[uuid.UUID]remembered{}} }

func (m *memo) Grants(ctx context.Context, userID uuid.UUID) (Grants, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if r, ok := m.read[userID]; ok && time.Since(r.at) < memoAge {
		return r.grants, nil
	}
	g, err := m.store.Grants(ctx, userID)
	if err != nil {
		return Grants{}, err
	}
	m.read[userID] = remembered{grants: g, at: time.Now()}
	return g, nil
}

type checkerKey struct{}

// WithChecker puts the checker of a request on its context.
func WithChecker(ctx context.Context, c *Checker) context.Context {
	return context.WithValue(ctx, checkerKey{}, c)
}

// From returns the checker of the context.
func From(ctx context.Context) (*Checker, bool) {
	c, ok := ctx.Value(checkerKey{}).(*Checker)
	return c, ok
}

// Can reports whether the person holds the right on the object and may use it now, by the checker of the context. A
// context without a checker (a job) holds nothing. A right that sleeps for the lack of a second factor is not held:
// a route that needs it has said so already, and a check behind a route only narrows the answer.
func Can(ctx context.Context, userID uuid.UUID, r Right, o Object) (bool, error) {
	c, ok := From(ctx)
	if !ok || userID == uuid.Nil {
		return false, nil
	}
	access, err := c.Access(ctx, userID, o)
	if err != nil {
		return false, err
	}
	return access.Active.Has(r), nil
}
