package authz

import "context"

// MissingKey is the delegation rule of spec §6.4: a role is given only by someone who holds every key of it at the scope.
// It returns the first key of the role that the subject does not hold there (ok false), skipping the keys in except: a
// rule that lets a holder of one key give a role without another key names that key there. Implicit and public keys are
// held by everyone and are skipped; a key the role does not make effective at the scope is skipped too.
func MissingKey(ctx context.Context, a Authorizer, s Subject, role Role, scope Scope, except ...Key) (missing Key, ok bool, err error) {
	for _, k := range role.Expanded() {
		if containsKey(except, k) {
			continue
		}
		spec, found := Lookup(k)
		if !found || !spec.Grantable() {
			continue
		}
		switch scope.Type {
		case ScopePlatform:
			if !role.EffectiveAt(k, ScopePlatform) && !role.EffectiveAt(k, ScopeEvent) {
				continue
			}
		default:
			if !role.EffectiveAt(k, ScopeEvent) {
				continue
			}
		}
		held, err := a.Check(ctx, s, k, scope)
		if err != nil {
			return "", false, err
		}
		if !held {
			return k, false, nil
		}
	}
	return "", true, nil
}

func containsKey(keys []Key, k Key) bool {
	for _, c := range keys {
		if c == k {
			return true
		}
	}
	return false
}
