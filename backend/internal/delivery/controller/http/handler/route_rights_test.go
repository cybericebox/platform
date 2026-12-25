package handler

import (
	"slices"
	"strings"
	"testing"

	"github.com/cybericebox/platform/backend/internal/authz"
	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/routerights"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
)

// asksAKey reports whether the declaration names a key beyond the ones every signed-in person or visitor holds.
func asksAKey(d *authz.Decl) bool {
	if d == nil {
		return false
	}
	return slices.ContainsFunc(d.Keys(), func(k authz.Key) bool {
		return k != authz.Self && k != authz.NotificationsSelf && k != authz.BannersView
	})
}

// Every route that asks for a key has its line in the table of rights, and every line belongs to such a route: a new
// route cannot be mounted without saying which right it needs.
func TestEveryRouteWithAKeyNamesItsRights(t *testing.T) {
	table := routerights.Table()
	for _, s := range buildRoutePolicy(t) {
		id := s.method + " " + strings.TrimPrefix(s.path, "/api")
		need, listed := routerights.Of(s.method, s.path)
		delete(table, id)
		// The sign-in gate only names a permission: what a signed-in caller may do is the line of the table. A route
		// without a line may ask nothing but a session or a public read.
		if !listed && slices.ContainsFunc(s.gates, func(p rbac.Permission) bool {
			return p != rbac.PermSelf && p != rbac.PermNotificationsSelf && p.RequireAuthentication()
		}) {
			t.Errorf("%s: gated by %v and not listed in routerights: any signed-in caller would pass", id, s.gates)
		}
		if asks := asksAKey(s.decl); asks != listed {
			t.Errorf("%s: asks a key = %v, listed in routerights = %v", id, asks, listed)
		}
		if !listed {
			continue
		}
		if len(need.All) == 0 && len(need.Any) == 0 {
			t.Errorf("%s: an empty need admits everybody", id)
		}
		for _, r := range need.Rights() {
			_, ok := rights.Lookup(r)
			if !ok {
				t.Errorf("%s: unknown right %s", id, r)
				continue
			}
		}
		// A right about no single object cannot be the only thing a route of one event or one module asks.
		if only := need.Rights(); len(only) == 1 {
			spec, _ := rights.Lookup(only[0])
			if kind := s.decl.Scope.Kind(); spec.AllOnly && (kind == "event" || kind == "object") {
				t.Errorf("%s: %s is held only on everything, the route is about one object", id, only[0])
			}
		}
	}
	for id := range table {
		t.Errorf("%s: listed in routerights, not mounted", id)
	}
}
