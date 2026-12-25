// Package guard is the one check of access for use cases: may the caller of this context do this to this object. The
// entry, or the job, puts the caller on the context; what the caller holds is loaded on the first question and read
// again when it is older than MaxAge, so a short request sees one snapshot and a long connection sees a revocation. The
// matching itself is that of rights.Checker.
package guard

import (
	"context"
	"errors"
	"fmt"
	"sync"
	"time"

	"github.com/gofrs/uuid"
	"github.com/rs/zerolog/log"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	secondFactorModel "github.com/cybericebox/platform/backend/internal/model/secondFactor"
)

// MaxAge is how long a caller answers from what was loaded before looking again.
const MaxAge = 30 * time.Second

// ErrNoCaller: the context says nothing about who calls. The answer is no; it is a fault of the caller of the use case.
var ErrNoCaller = errors.New("access: no caller on the context")

// ErrNotAPerson: there is no person whose own object or own row could be looked for: nobody signed in, the platform,
// a session that is over, or an account that is not in use.
var ErrNotAPerson = errors.New("access: the caller is not a person")

// ErrEventSession: the session of a sign-in code knows the person only inside its event; ask Own with the event.
var ErrEventSession = fmt.Errorf("%w outside the event of the session", ErrNotAPerson)

// State tells whether what was loaded for a person is still theirs.
type State struct {
	// Version grows with every change of the roles and groups the person holds.
	Version int64
	// Admitted: the account is one the gate lets in, neither blocked nor removed. An account whose set-up is not finished
	// is admitted and has its own rows.
	Admitted bool
	// Active: the set-up is finished, so the roles of the account count.
	Active bool
}

// Source reads what a person holds.
type Source interface {
	rights.Store
	State(ctx context.Context, userID uuid.UUID) (State, error)
	// InTransaction: what is read on this context comes from a transaction that is still open.
	InTransaction(ctx context.Context) bool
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
	// report receives the differences of the comparison (CompareTo); nil: off.
	report func(Disagreement)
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
	// event is the one event of a sign-in code session.
	event uuid.UUID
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

// EventSession is a person signed in with the code of one event: a participant of it. No role of theirs counts, and only
// their own rows of that event are theirs.
func (g *Guard) EventSession(userID, eventID uuid.UUID, alive func() bool) *Caller {
	return &Caller{kind: KindPerson, guard: g, userID: userID, via: ViaEventCode, event: eventID, alive: alive}
}

// inside: the event is one this caller has own rows in.
func (c *Caller) inside(eventID uuid.UUID) bool {
	return c.via != ViaEventCode || (eventID != uuid.Nil && eventID == c.event)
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

// Can reports whether the caller may use the right on the object, now: the question to refuse with. A right that is held
// and sleeps for the lack of a second factor is refused with secondFactorModel.ErrSecondFactorNeeded, so that the person
// is told; every other refusal is false with no error.
func Can(ctx context.Context, r rights.Right, on rights.Object) (bool, error) {
	c, err := caller(ctx)
	if err != nil {
		return false, err
	}
	switch c.kind {
	case KindPlatform:
		return c.own.Has(r), nil
	case KindPerson:
		// A sign-in code proves less than a sign-in: it opens what a participant has, never what a role gives.
		if c.via == ViaEventCode {
			return false, nil
		}
		checker, userID, err := c.checker(ctx)
		if err != nil || checker == nil {
			return false, err
		}
		return checker.Check(ctx, userID, r, on)
	}
	return false, nil
}

// Holds is Can as the question to narrow an answer with (a column to mask, a button to hide): a right that waits for a
// second factor is a plain no.
func Holds(ctx context.Context, r rights.Right, on rights.Object) (bool, error) {
	held, err := Can(ctx, r, on)
	if errors.Is(err, secondFactorModel.ErrSecondFactorNeeded.Err()) {
		return false, nil
	}
	return held, err
}

// Where returns where the caller may use the right, to narrow a list: a right that waits for a second factor is held
// nowhere.
func Where(ctx context.Context, r rights.Right) (rights.Scopes, error) {
	c, err := caller(ctx)
	if err != nil {
		return rights.Scopes{}, err
	}
	switch c.kind {
	case KindPlatform:
		return rights.Scopes{All: c.own.Has(r)}, nil
	case KindPerson:
		if c.via == ViaEventCode {
			return rights.Scopes{}, nil
		}
		checker, userID, err := c.checker(ctx)
		if err != nil || checker == nil {
			return rights.Scopes{}, err
		}
		scopes, err := checker.Scopes(ctx, userID, r)
		switch {
		case errors.Is(err, secondFactorModel.ErrSecondFactorNeeded.Err()):
			return rights.Scopes{}, nil
		case err != nil:
			return rights.Scopes{}, err
		}
		return scopes, nil
	}
	return rights.Scopes{}, nil
}

// Person returns the person who calls, for their own objects and own rows anywhere. A session of a sign-in code is
// refused (ErrEventSession): it has own rows only inside its event.
func Person(ctx context.Context) (uuid.UUID, error) {
	return person(ctx, func(c *Caller) error {
		if c.via == ViaEventCode {
			return ErrEventSession
		}
		return nil
	})
}

// Own returns the person who calls, for their own rows of one event.
func Own(ctx context.Context, eventID uuid.UUID) (uuid.UUID, error) {
	return person(ctx, func(c *Caller) error {
		if !c.inside(eventID) {
			return ErrEventSession
		}
		return nil
	})
}

func person(ctx context.Context, admits func(*Caller) error) (uuid.UUID, error) {
	c, err := caller(ctx)
	if err != nil {
		return uuid.Nil, err
	}
	if c.kind != KindPerson || (c.alive != nil && !c.alive()) {
		return uuid.Nil, ErrNotAPerson
	}
	if err = admits(c); err != nil {
		return uuid.Nil, err
	}
	// The account may have been blocked or removed since the request or the job began.
	c.mu.Lock()
	defer c.mu.Unlock()
	now, err := c.snapshot(ctx)
	switch {
	case err != nil:
		return uuid.Nil, err
	case !now.state.Admitted:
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

// checker answers from a snapshot; nil when the session no longer counts.
func (c *Caller) checker(ctx context.Context) (*rights.Checker, uuid.UUID, error) {
	if c.alive != nil && !c.alive() {
		return nil, uuid.Nil, nil
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	now, err := c.snapshot(ctx)
	if err != nil {
		return nil, uuid.Nil, err
	}
	return rights.NewChecker(held(now.grants), factorOf{c, now.kept}, c.guard.now), c.userID, nil
}

// snapshot is what a person holds as one question sees it.
type snapshot struct {
	state  State
	grants rights.Grants
	// kept: it is remembered for the next question.
	kept bool
}

// snapshot loads what the person holds, or looks whether what is remembered is still right; the lock is held. The state
// is read before the grants: a change between the two reads is then seen by the next look. What is read inside an open
// transaction is used and not remembered: it may hold changes that are rolled back.
func (c *Caller) snapshot(ctx context.Context) (snapshot, error) {
	now := c.guard.now()
	if c.loaded && now.Sub(c.loadedAt) < c.guard.maxAge {
		return snapshot{c.state, c.grants, true}, nil
	}
	state, err := c.guard.source.State(ctx, c.userID)
	if err != nil {
		return snapshot{}, err
	}
	out := snapshot{state: state, grants: c.grants}
	if !c.loaded || state != c.state {
		out.grants = rights.Grants{}
		if state.Active {
			if out.grants, err = c.guard.source.Grants(ctx, c.userID); err != nil {
				return snapshot{}, err
			}
		}
	}
	if !c.guard.source.InTransaction(ctx) {
		c.state, c.grants, c.loaded, c.loadedAt, c.factor, out.kept = out.state, out.grants, true, now, nil, true
	}
	return out, nil
}

// held is a snapshot as the checker reads it.
type held rights.Grants

func (h held) Grants(context.Context, uuid.UUID) (rights.Grants, error) { return rights.Grants(h), nil }

// factorOf asks once per remembered snapshot whether the person has a second factor.
type factorOf struct {
	c    *Caller
	keep bool
}

func (f factorOf) HasSecondFactor(ctx context.Context, userID uuid.UUID) (bool, error) {
	if f.keep {
		f.c.mu.Lock()
		defer f.c.mu.Unlock()
		if f.c.factor != nil {
			return *f.c.factor, nil
		}
	}
	if f.c.guard.factors == nil {
		return false, nil
	}
	has, err := f.c.guard.factors.HasSecondFactor(ctx, userID)
	if err != nil {
		return false, err
	}
	if f.keep {
		f.c.factor = &has
	}
	return has, nil
}
