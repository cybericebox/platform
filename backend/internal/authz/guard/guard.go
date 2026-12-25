// Package guard is the one check of access for use cases: may the caller of this context do this to this object. The
// entry, or the job, puts the caller on the context; what the caller holds is loaded on the first question and read
// again when it is older than MaxAge, so a short request sees one snapshot and a long connection sees a revocation. The
// matching itself is that of rights.Checker.
package guard

import (
	"context"
	"errors"
	"sync"
	"time"

	"github.com/gofrs/uuid"
	"github.com/rs/zerolog/log"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
)

// MaxAge is how long a caller answers from what was loaded before looking again.
const MaxAge = 30 * time.Second

// ErrNoCaller: the context says nothing about who calls. The answer is no; it is a fault of the caller of the use case.
var ErrNoCaller = errors.New("access: no caller on the context")

// ErrNotAPerson: the caller is not a person, so there is no own object or own row to look for.
var ErrNotAPerson = errors.New("access: the caller is not a person")

// State tells whether what was loaded for a person is still theirs.
type State struct {
	// Version grows with every change of the roles and groups the person holds.
	Version int64
	// InUse: the account is active and not deleted.
	InUse bool
}

// Source reads what a person holds.
type Source interface {
	rights.Store
	State(ctx context.Context, userID uuid.UUID) (State, error)
}

// Via is the door a person came through.
type Via string

const (
	ViaSite      Via = "site"
	ViaEventCode Via = "event-code"
	ViaJob       Via = "job"
)

// Kind is who calls.
type Kind uint8

const (
	KindAnonymous Kind = iota + 1
	KindPerson
	// KindPlatform is the platform itself: a job or a command with a name and the rights it needs.
	KindPlatform
)

// Guard builds callers.
type Guard struct {
	source  Source
	factors rights.Factors
	maxAge  time.Duration
	now     func() time.Time
}

// New builds a guard; factors says who has a second factor (nil: nobody).
func New(source Source, factors rights.Factors) *Guard {
	return &Guard{source: source, factors: factors, maxAge: MaxAge, now: time.Now}
}

// Caller is who calls, for one request, one connection or one job.
type Caller struct {
	kind  Kind
	guard *Guard

	// person
	userID uuid.UUID
	via    Via
	// alive reports whether the session still counts; nil: there is no session to lose.
	alive func() bool

	// platform
	name string
	own  rights.Set

	mu       sync.Mutex
	loaded   bool
	loadedAt time.Time
	state    State
	grants   rights.Grants
	factor   *bool
}

// Person is a signed-in person, or the person a job works for.
func (g *Guard) Person(userID uuid.UUID, via Via, alive func() bool) *Caller {
	return &Caller{kind: KindPerson, guard: g, userID: userID, via: via, alive: alive}
}

// Anonymous is a request without a session: it holds nothing.
func (g *Guard) Anonymous() *Caller { return &Caller{kind: KindAnonymous, guard: g} }

// Platform is the platform itself. It holds, on everything, the rights named and those they require, and nothing else.
func (g *Guard) Platform(name string, need ...rights.Right) *Caller {
	own := rights.Set{}
	var add func(rights.Right)
	add = func(r rights.Right) {
		if own.Has(r) {
			return
		}
		spec, ok := rights.Lookup(r)
		if !ok {
			return
		}
		own.Add(r)
		for _, required := range spec.Requires {
			add(required)
		}
	}
	for _, r := range need {
		add(r)
	}
	return &Caller{kind: KindPlatform, guard: g, name: name, own: own}
}

// Kind, Via and Name describe the caller, for the journal.
func (c *Caller) Kind() Kind   { return c.kind }
func (c *Caller) Via() Via     { return c.via }
func (c *Caller) Name() string { return c.name }

type callerKey struct{}

// With puts the caller on the context.
func With(ctx context.Context, c *Caller) context.Context {
	return context.WithValue(ctx, callerKey{}, c)
}

// From returns the caller of the context.
func From(ctx context.Context) (*Caller, bool) {
	c, ok := ctx.Value(callerKey{}).(*Caller)
	return c, ok && c != nil
}

func caller(ctx context.Context) (*Caller, error) {
	if c, ok := From(ctx); ok {
		return c, nil
	}
	log.Error().Caller(2).Msg("Access asked without a caller on the context")
	return nil, ErrNoCaller
}

// Can reports whether the caller may use the right on the object, now. A right that is held and sleeps for the lack of
// a second factor is refused with secondFactorModel.ErrSecondFactorNeeded. Every other refusal is false with no error.
func Can(ctx context.Context, r rights.Right, on rights.Object) (bool, error) {
	c, err := caller(ctx)
	if err != nil {
		return false, err
	}
	switch c.kind {
	case KindPlatform:
		return c.own.Has(r), nil
	case KindPerson:
		checker, userID, err := c.checker(ctx)
		if err != nil || checker == nil {
			return false, err
		}
		return checker.Check(ctx, userID, r, on)
	}
	return false, nil
}

// Where returns where the caller may use the right, for lists.
func Where(ctx context.Context, r rights.Right) (rights.Scopes, error) {
	c, err := caller(ctx)
	if err != nil {
		return rights.Scopes{}, err
	}
	switch c.kind {
	case KindPlatform:
		return rights.Scopes{All: c.own.Has(r)}, nil
	case KindPerson:
		checker, userID, err := c.checker(ctx)
		if err != nil || checker == nil {
			return rights.Scopes{}, err
		}
		return checker.Scopes(ctx, userID, r)
	}
	return rights.Scopes{}, nil
}

// Person returns the person who calls, for their own objects and own rows.
func Person(ctx context.Context) (uuid.UUID, error) {
	c, err := caller(ctx)
	if err != nil {
		return uuid.Nil, err
	}
	if c.kind != KindPerson || (c.alive != nil && !c.alive()) {
		return uuid.Nil, ErrNotAPerson
	}
	return c.userID, nil
}

// Reload forgets what was loaded: for a request that has just changed its own rights (creating a module makes its
// author).
func Reload(ctx context.Context) {
	if c, ok := From(ctx); ok {
		c.mu.Lock()
		defer c.mu.Unlock()
		c.loaded = false
	}
}

// checker answers from the loaded snapshot; nil when the session no longer counts.
func (c *Caller) checker(ctx context.Context) (*rights.Checker, uuid.UUID, error) {
	if c.alive != nil && !c.alive() {
		return nil, uuid.Nil, nil
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if err := c.refresh(ctx); err != nil {
		return nil, uuid.Nil, err
	}
	return rights.NewChecker(held(c.grants), factorOf{c}, c.guard.now), c.userID, nil
}

// refresh loads the snapshot, or looks whether an old one is still right. The state is read before the grants: a change
// between the two reads is then seen by the next look.
func (c *Caller) refresh(ctx context.Context) error {
	now := c.guard.now()
	if c.loaded && now.Sub(c.loadedAt) < c.guard.maxAge {
		return nil
	}
	state, err := c.guard.source.State(ctx, c.userID)
	if err != nil {
		return err
	}
	if !c.loaded || state != c.state {
		grants := rights.Grants{}
		if state.InUse {
			if grants, err = c.guard.source.Grants(ctx, c.userID); err != nil {
				return err
			}
		}
		c.grants, c.state = grants, state
	}
	c.loaded, c.loadedAt, c.factor = true, now, nil
	return nil
}

// held is the snapshot as the checker reads it.
type held rights.Grants

func (h held) Grants(context.Context, uuid.UUID) (rights.Grants, error) { return rights.Grants(h), nil }

// factorOf asks once per snapshot whether the person has a second factor.
type factorOf struct{ c *Caller }

func (f factorOf) HasSecondFactor(ctx context.Context, userID uuid.UUID) (bool, error) {
	f.c.mu.Lock()
	known := f.c.factor
	f.c.mu.Unlock()
	if known != nil {
		return *known, nil
	}
	if f.c.guard.factors == nil {
		return false, nil
	}
	has, err := f.c.guard.factors.HasSecondFactor(ctx, userID)
	if err != nil {
		return false, err
	}
	f.c.mu.Lock()
	f.c.factor = &has
	f.c.mu.Unlock()
	return has, nil
}
