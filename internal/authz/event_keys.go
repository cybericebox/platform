package authz

import (
	"context"
	"slices"

	"github.com/gofrs/uuid"
	"github.com/rs/zerolog/log"

	eventManagerModel "github.com/cybericebox/backend/internal/model/eventManager"
	"github.com/cybericebox/backend/internal/model/rbac"
)

// isEventKey reports whether a catalogue key is an event key: it may be granted at an event and is not one of the
// implicit or public keys (those come with GET /api/auth/access, whatever the event).
func isEventKey(spec KeySpec) bool { return spec.Allows(ScopeEvent) && !implicitKey(spec) }

// LegacyEventKeys lists the event keys that today's checks give a caller at one event, in catalogue order: the
// platform permissions of the caller's role and, when they have a membership in the event, the checks of that
// membership, as the Legacy map declares them. It is what AUTHZ_MODE gate answers where the keys mode asks the
// evaluator. membership is nil for a caller who is no member of the event.
func LegacyEventKeys(role rbac.Role, membership *eventManagerModel.Role) []Key {
	var out []Key
	for _, spec := range catalogue {
		if isEventKey(spec) && legacyHolds(role, membership, spec.Key) {
			out = append(out, spec.Key)
		}
	}
	return out
}

func legacyHolds(role rbac.Role, membership *eventManagerModel.Role, k Key) bool {
	l, ok := legacy[k]
	if !ok {
		return false
	}
	if l.Check == CheckNew && len(l.Permissions) == 0 {
		// Nothing decides it today: only the wildcard (super_admin) holds it.
		return role.HasPermission(rbac.PermAll)
	}
	if platformPermissionHeld(role, l.Permissions) {
		return true
	}
	if l.Check != "" && membership != nil && slices.Contains(l.Check.EventRoles(), *membership) {
		return true
	}
	for _, carrier := range l.CarriedBy {
		if platformPermissionHeld(role, legacy[carrier].Permissions) {
			return true
		}
	}
	return false
}

func platformPermissionHeld(role rbac.Role, permissions []rbac.Permission) bool {
	return slices.ContainsFunc(permissions, role.HasPermission)
}

// HeldEventKeys lists the event keys the caller holds at one event by the key check, in catalogue order.
func HeldEventKeys(h Holds, eventID uuid.UUID) ([]Key, error) {
	var out []Key
	for _, spec := range catalogue {
		if !isEventKey(spec) {
			continue
		}
		held, err := h.Event(spec.Key, eventID)
		if err != nil {
			return nil, err
		}
		if held {
			out = append(out, spec.Key)
		}
	}
	return out, nil
}

// DecideKeys is Decide for a list of keys: gate (and a context without a key check) returns old() and nothing else
// runs; compare returns old() and logs a disagreement with the key check; keys returns the key check, and an error of
// it is returned to the caller (fail closed). Both lists are in catalogue order.
func DecideKeys(ctx context.Context, site string, old func() ([]Key, error), keys func(Holds) ([]Key, error)) ([]Key, error) {
	g, ok := activeGuard(ctx)
	if !ok {
		return old()
	}
	s, _ := SubjectFromContext(ctx)
	h := Holds{ctx: ctx, g: g, s: s}
	if g.mode == ModeKeys {
		return keys(h)
	}
	oldKeys, err := old()
	if err != nil {
		return oldKeys, err
	}
	keyList, keyErr := keys(h)
	switch {
	case keyErr != nil:
		log.Warn().Err(keyErr).Str("site", site).Msg("authz: key check failed")
	case !slices.Equal(oldKeys, keyList):
		missing, extra := diffKeys(oldKeys, keyList)
		log.Warn().Str("site", site).Str("user_id", s.UserID.String()).Strs("gate_only", keyNames(missing)).
			Strs("keys_only", keyNames(extra)).Msg("authz disagreement")
	}
	return oldKeys, nil
}

// diffKeys returns the keys only in a and the keys only in b.
func diffKeys(a, b []Key) (onlyA, onlyB []Key) {
	for _, k := range a {
		if !slices.Contains(b, k) {
			onlyA = append(onlyA, k)
		}
	}
	for _, k := range b {
		if !slices.Contains(a, k) {
			onlyB = append(onlyB, k)
		}
	}
	return onlyA, onlyB
}

func keyNames(keys []Key) []string {
	out := make([]string, len(keys))
	for i, k := range keys {
		out[i] = string(k)
	}
	return out
}
