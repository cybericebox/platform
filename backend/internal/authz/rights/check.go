package rights

import (
	"context"
	"slices"
	"time"

	"github.com/gofrs/uuid"

	secondFactorModel "github.com/cybericebox/platform/backend/internal/model/secondFactor"
)

// Object is what a right is asked about: all objects, one event or one module.
type Object struct {
	event  uuid.UUID
	module uuid.UUID
}

// EventID is the event of the object (of a module, the event that owns it); uuid.Nil when it has none.
func (o Object) EventID() uuid.UUID { return o.event }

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

// Appointed keeps what the person was given on single events, and full access: a role on all objects, whatever it
// holds, gives no place at an event.
func (g Grants) Appointed() Grants {
	out := Grants{Events: g.Events}
	for _, grant := range g.All {
		if grant.Full {
			out.All = append(out.All, grant)
		}
	}
	return out
}

// Store reads the grants of one person.
type Store interface {
	Grants(ctx context.Context, userID uuid.UUID) (Grants, error)
}

// Factors says whether a person has a second factor: a passkey or an authenticator app that counts.
type Factors interface {
	HasSecondFactor(ctx context.Context, userID uuid.UUID) (bool, error)
}

type factorsOff struct{}

func (factorsOff) HasSecondFactor(context.Context, uuid.UUID) (bool, error) { return true, nil }

// FactorsOff switches the second factor requirement off; only a local or development environment may use it.
var FactorsOff Factors = factorsOff{}

// Access is what a person holds on an object: the rights that act, and those that sleep until a second factor is
// added.
type Access struct {
	Active   Set
	Inactive Set
}

// Checker answers whether a person holds a right on an object. It is the one check of the platform.
type Checker struct {
	store   Store
	factors Factors
	now     func() time.Time
}

// NewChecker builds a Checker; now is the clock (nil: time.Now). Without factors nobody has one.
func NewChecker(store Store, factors Factors, now func() time.Time) *Checker {
	if now == nil {
		now = time.Now
	}
	return &Checker{store: store, factors: factors, now: now}
}

// Check reports whether the person may use the right on the object. A right that is held but sleeps for the lack of a
// second factor is refused with secondFactorModel.ErrSecondFactorNeeded. Nobody (uuid.Nil) holds nothing.
func (c *Checker) Check(ctx context.Context, userID uuid.UUID, r Right, o Object) (bool, error) {
	access, err := c.Access(ctx, userID, o)
	switch {
	case err != nil:
		return false, err
	case access.Active.Has(r):
		return true, nil
	case access.Inactive.Has(r):
		return false, secondFactorModel.ErrSecondFactorNeeded.Err()
	}
	return false, nil
}

// Access returns what the person holds on the object, active and inactive.
func (c *Checker) Access(ctx context.Context, userID uuid.UUID, o Object) (Access, error) {
	g, err := c.grants(ctx, userID)
	if err != nil {
		return Access{}, err
	}
	return c.split(ctx, userID, g.Held(c.now(), o))
}

// split puts to sleep the rights that need a second factor the person has not added, and those that require them. The
// factor is asked for only when such a right is held.
func (c *Checker) split(ctx context.Context, userID uuid.UUID, held Set) (Access, error) {
	awake := Set{}
	for r := range held {
		if spec, _ := Lookup(r); !spec.RequiresSecondFactor {
			awake.Add(r)
		}
	}
	if len(awake) == len(held) {
		return Access{Active: held, Inactive: Set{}}, nil
	}
	has, err := c.hasFactor(ctx, userID)
	if err != nil {
		return Access{}, err
	}
	if has {
		return Access{Active: held, Inactive: Set{}}, nil
	}
	out := Access{Active: awake.effective(), Inactive: Set{}}
	for r := range held {
		if !out.Active.Has(r) {
			out.Inactive.Add(r)
		}
	}
	return out, nil
}

// Scopes returns where the person may use the right, for lists. When the right is held somewhere but sleeps for the
// lack of a second factor, the answer is secondFactorModel.ErrSecondFactorNeeded.
func (c *Checker) Scopes(ctx context.Context, userID uuid.UUID, r Right) (Scopes, error) {
	g, err := c.grants(ctx, userID)
	if err != nil {
		return Scopes{}, err
	}
	out := g.Scopes(c.now(), r)
	spec, _ := Lookup(r)
	if !spec.RequiresSecondFactor || (!out.All && len(out.Events) == 0 && len(out.Modules) == 0) {
		return out, nil
	}
	has, err := c.hasFactor(ctx, userID)
	if err != nil {
		return Scopes{}, err
	}
	if !has {
		return Scopes{}, secondFactorModel.ErrSecondFactorNeeded.Err()
	}
	return out, nil
}

func (c *Checker) hasFactor(ctx context.Context, userID uuid.UUID) (bool, error) {
	if c.factors == nil {
		return false, nil
	}
	return c.factors.HasSecondFactor(ctx, userID)
}

func (c *Checker) grants(ctx context.Context, userID uuid.UUID) (Grants, error) {
	if userID == uuid.Nil {
		return Grants{}, nil
	}
	return c.store.Grants(ctx, userID)
}

// Appointed is what counts for a matter of the people of an event itself (Grants.Appointed): where they hold every one
// of the rights. Second factors are not asked, so it is for rights that need none.
func (c *Checker) Appointed(ctx context.Context, userID uuid.UUID, want []Right) (events []uuid.UUID, all bool, err error) {
	g, err := c.grants(ctx, userID)
	if err != nil {
		return nil, false, err
	}
	g, now, wanted := g.Appointed(), c.now(), NewSet(want...)
	if len(g.Held(now, All()).Missing(wanted)) == 0 {
		return nil, true, nil
	}
	events = []uuid.UUID{}
	for id := range g.Events {
		if len(g.Held(now, Event(id)).Missing(wanted)) == 0 {
			events = append(events, id)
		}
	}
	slices.SortFunc(events, func(a, b uuid.UUID) int { return slices.Compare(a[:], b[:]) })
	return events, false, nil
}

// FullAccess reports whether the person holds the built-in role of full access on everything.
func (c *Checker) FullAccess(ctx context.Context, userID uuid.UUID) (bool, error) {
	g, err := c.grants(ctx, userID)
	if err != nil {
		return false, err
	}
	now := c.now()
	return slices.ContainsFunc(g.All, func(grant Grant) bool { return grant.Full && grant.live(now) }), nil
}

// RoleSet is what a stored role gives: its rights, or every right for the built-in role of full access.
func RoleSet(builtin bool, names []string) Set {
	if builtin {
		return AllRights()
	}
	s := Set{}
	for _, n := range names {
		s.Add(Right(n))
	}
	return s
}

// Covers is the delegation rule: the person holds every one of the rights on the object, awake. When only sleeping
// rights stand in the way the answer is secondFactorModel.ErrSecondFactorNeeded.
func (c *Checker) Covers(ctx context.Context, userID uuid.UUID, want Set, o Object) (bool, error) {
	access, err := c.Access(ctx, userID, o)
	if err != nil {
		return false, err
	}
	missing := access.Active.Missing(want)
	for _, r := range missing {
		if access.Inactive.Has(r) {
			return false, secondFactorModel.ErrSecondFactorNeeded.Err()
		}
	}
	return len(missing) == 0, nil
}
