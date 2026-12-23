package rights

import (
	"context"
	"slices"

	"github.com/gofrs/uuid"
)

// Records is what the rule of acting on accounts reads.
type Records interface {
	// RecordGrants is everything given to a person and still in force, whatever the state of the account: a blocked
	// account keeps what it was given, so it is not open to somebody who holds less.
	RecordGrants(ctx context.Context, userID uuid.UUID) (Grants, error)
	// RoleSet is the rights of a role of the platform; found is false for a key with no role.
	RoleSet(ctx context.Context, key string) (set Set, found bool, err error)
}

// Accounts is the delegation rule for what is done to the account of a person: nobody blocks, deletes, invites again,
// signs out or changes the access of a person who holds something they do not hold, on the same objects.
type Accounts struct {
	checker *Checker
	records Records
}

func NewAccounts(checker *Checker, records Records) *Accounts {
	return &Accounts{checker: checker, records: records}
}

// Has reports whether the actor may use the right on everything.
func (a *Accounts) Has(ctx context.Context, actorID uuid.UUID, r Right) (bool, error) {
	return a.checker.Check(ctx, actorID, r, All())
}

// MayManage reports whether the actor holds everything the person holds.
func (a *Accounts) MayManage(ctx context.Context, actorID, userID uuid.UUID) (bool, error) {
	held, err := a.records.RecordGrants(ctx, userID)
	if err != nil {
		return false, err
	}
	now := a.checker.now()
	type part struct {
		object Object
		want   Set
	}
	parts := []part{{All(), held.Held(now, All())}}
	for event := range held.Events {
		parts = append(parts, part{Event(event), held.Held(now, Event(event))})
	}
	for module := range held.Modules {
		parts = append(parts, part{Module(module, uuid.Nil), held.Held(now, Module(module, uuid.Nil))})
	}
	for _, p := range parts {
		ok, err := a.checker.Covers(ctx, actorID, p.want, p.object)
		if err != nil || !ok {
			return false, err
		}
	}
	return true, nil
}

// MayGiveRole reports whether the actor may give or take away a platform role by its key: they give roles and hold
// every right of this one. A key with no role (a plain account) gives nothing and asks nothing.
func (a *Accounts) MayGiveRole(ctx context.Context, actorID uuid.UUID, key string) (bool, error) {
	set, found, err := a.records.RoleSet(ctx, key)
	if err != nil || !found {
		return err == nil, err
	}
	gives, err := a.checker.Check(ctx, actorID, RolesGrant, All())
	if err != nil || !gives {
		return false, err
	}
	return a.checker.Covers(ctx, actorID, set, All())
}

// HoldsSecondFactorRight reports whether something given to the person needs a second factor.
func (a *Accounts) HoldsSecondFactorRight(ctx context.Context, userID uuid.UUID) (bool, error) {
	held, err := a.records.RecordGrants(ctx, userID)
	if err != nil {
		return false, err
	}
	now := a.checker.now()
	needs := func(set Set) bool {
		return slices.ContainsFunc(set.List(), func(r Right) bool {
			spec, _ := Lookup(r)
			return spec.RequiresSecondFactor
		})
	}
	if needs(held.Held(now, All())) {
		return true, nil
	}
	for event := range held.Events {
		if needs(held.Held(now, Event(event))) {
			return true, nil
		}
	}
	for module := range held.Modules {
		if needs(held.Held(now, Module(module, uuid.Nil))) {
			return true, nil
		}
	}
	return false, nil
}

// HoldsFullAccess reports whether the person was given the role that holds every right.
func (a *Accounts) HoldsFullAccess(ctx context.Context, userID uuid.UUID) (bool, error) {
	held, err := a.records.RecordGrants(ctx, userID)
	if err != nil {
		return false, err
	}
	now := a.checker.now()
	return slices.ContainsFunc(held.All, func(g Grant) bool { return g.Full && g.live(now) }), nil
}

// HoldsAnything reports whether something is given to the person anywhere: they are no plain participant.
func (a *Accounts) HoldsAnything(ctx context.Context, userID uuid.UUID) (bool, error) {
	held, err := a.records.RecordGrants(ctx, userID)
	if err != nil {
		return false, err
	}
	now := a.checker.now()
	lives := func(list []Grant) bool {
		return slices.ContainsFunc(list, func(g Grant) bool { return g.live(now) })
	}
	if lives(held.All) {
		return true, nil
	}
	for _, list := range held.Events {
		if lives(list) {
			return true, nil
		}
	}
	for _, list := range held.Modules {
		if lives(list) {
			return true, nil
		}
	}
	return false, nil
}

// OnEverything is what the person holds on every object, asleep or not, and whether it is full access.
func (a *Accounts) OnEverything(ctx context.Context, userID uuid.UUID) (Set, bool, error) {
	held, err := a.records.RecordGrants(ctx, userID)
	if err != nil {
		return nil, false, err
	}
	now := a.checker.now()
	full := slices.ContainsFunc(held.All, func(g Grant) bool { return g.Full && g.live(now) })
	return held.Held(now, All()), full, nil
}
