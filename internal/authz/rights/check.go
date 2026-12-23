package rights

import (
	"context"
	"slices"
	"time"

	"github.com/gofrs/uuid"
)

// Object is what a right is asked about: all objects, one event or one module.
type Object struct {
	event  uuid.UUID
	module uuid.UUID
}

// All is every object, and the platform itself.
func All() Object { return Object{} }

// Event is one event.
func Event(id uuid.UUID) Object { return Object{event: id} }

// Module is one module; ownerEvent is the event that owns it, uuid.Nil for a catalog module. What is given at the
// owner event reaches the module.
func Module(id, ownerEvent uuid.UUID) Object { return Object{module: id, event: ownerEvent} }

// Grant is a role a person holds, their own or through a group. A zero ExpiresAt never expires.
type Grant struct {
	Role string
	// Full marks the built-in role of full access.
	Full      bool
	Rights    []Right
	ExpiresAt time.Time
}

func (g Grant) live(now time.Time) bool { return g.ExpiresAt.IsZero() || now.Before(g.ExpiresAt) }

// Grants are all the roles a person holds: on all objects, on single events and on single modules.
type Grants struct {
	All     []Grant
	Events  map[uuid.UUID][]Grant
	Modules map[uuid.UUID][]Grant
}

// add puts into the set what the live grants hold, limited to the classes asked (none: every class).
func add(s Set, grants []Grant, now time.Time, classes ...Class) {
	for _, g := range grants {
		if !g.live(now) {
			continue
		}
		rs := g.Rights
		if g.Full {
			rs = AllRights().List()
		}
		for _, r := range rs {
			spec, ok := Lookup(r)
			if ok && (len(classes) == 0 || (!spec.AllOnly && slices.Contains(classes, spec.Class))) {
				s.Add(r)
			}
		}
	}
}

// Held returns what the person holds on the object: the grants on all objects, those on the object and, for a module,
// those on the event that owns it. A right whose requirement is not held does nothing.
func (g Grants) Held(now time.Time, o Object) Set {
	s := Set{}
	add(s, g.All, now)
	switch {
	case o.module != uuid.Nil:
		add(s, g.Modules[o.module], now, ClassModule)
		if o.event != uuid.Nil {
			add(s, g.Events[o.event], now, ClassModule)
		}
	case o.event != uuid.Nil:
		add(s, g.Events[o.event], now, ClassEvent, ClassModule)
	}
	return s.effective()
}

// Scopes says where a person holds a right, for lists: on everything, or on these events and modules. A module right
// held on an event reaches the modules that event owns.
type Scopes struct {
	All     bool
	Events  []uuid.UUID
	Modules []uuid.UUID
}

// Scopes returns where the person holds the right.
func (g Grants) Scopes(now time.Time, r Right) Scopes {
	if g.Held(now, All()).Has(r) {
		return Scopes{All: true}
	}
	var out Scopes
	for id := range g.Events {
		if g.Held(now, Event(id)).Has(r) {
			out.Events = append(out.Events, id)
		}
	}
	for id := range g.Modules {
		if g.Held(now, Module(id, uuid.Nil)).Has(r) {
			out.Modules = append(out.Modules, id)
		}
	}
	compare := func(a, b uuid.UUID) int { return slices.Compare(a[:], b[:]) }
	slices.SortFunc(out.Events, compare)
	slices.SortFunc(out.Modules, compare)
	return out
}

// SecondFactorDue reports that the person holds a right that makes a second factor mandatory.
func (g Grants) SecondFactorDue(now time.Time) bool {
	for r := range g.Held(now, All()) {
		if SecondFactorRequired(r, true) {
			return true
		}
	}
	return false
}

// Store reads the grants of one person.
type Store interface {
	Grants(ctx context.Context, userID uuid.UUID) (Grants, error)
}

// Checker answers whether a person holds a right on an object. It is the one check of the platform.
type Checker struct {
	store Store
	now   func() time.Time
}

// NewChecker builds a Checker; now is the clock (nil: time.Now).
func NewChecker(store Store, now func() time.Time) *Checker {
	if now == nil {
		now = time.Now
	}
	return &Checker{store: store, now: now}
}

// Check reports whether the person holds the right on the object. Nobody (uuid.Nil) holds nothing.
func (c *Checker) Check(ctx context.Context, userID uuid.UUID, r Right, o Object) (bool, error) {
	held, err := c.Held(ctx, userID, o)
	return held.Has(r), err
}

// Held returns what the person holds on the object.
func (c *Checker) Held(ctx context.Context, userID uuid.UUID, o Object) (Set, error) {
	g, err := c.grants(ctx, userID)
	if err != nil {
		return nil, err
	}
	return g.Held(c.now(), o), nil
}

// Scopes returns where the person holds the right.
func (c *Checker) Scopes(ctx context.Context, userID uuid.UUID, r Right) (Scopes, error) {
	g, err := c.grants(ctx, userID)
	if err != nil {
		return Scopes{}, err
	}
	return g.Scopes(c.now(), r), nil
}

func (c *Checker) grants(ctx context.Context, userID uuid.UUID) (Grants, error) {
	if userID == uuid.Nil {
		return Grants{}, nil
	}
	return c.store.Grants(ctx, userID)
}
