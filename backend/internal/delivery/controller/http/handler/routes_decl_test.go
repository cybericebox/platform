package handler

import (
	"fmt"
	"os"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"

	"github.com/cybericebox/platform/backend/internal/authz"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
)

// The route declarations: every mounted route declares its keys and scope source (authz.Decl, through the
// protector's Route). TestEveryRouteDeclaresKeys is the ratchet of the routes that declare nothing yet. What each
// route declares is recorded in testdata/routes.golden and who it opens to in testdata/routes.rights-matrix: a new,
// changed, removed or newly public route fails there until the files are regenerated and the difference reviewed.
//
// The rules over the declarations themselves (keys in the catalogue, scope sources, .delete keys, no bare self in the
// staff areas, service routes) are tools/checkroutes, which reads the keys column of routes.golden.

const (
	undeclaredPath   = "testdata/routes.undeclared"
	eventObjectsPath = "testdata/routes.event-objects"
)

// readRouteList reads a list of routes with their reasons, one "METHOD /api/path | reason" per line; # starts a
// comment.
func readRouteList(t *testing.T, path string) map[string]string {
	t.Helper()
	b, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read %s: %v", path, err)
	}
	out := map[string]string{}
	for n, line := range strings.Split(string(b), "\n") {
		line = strings.TrimSpace(line)
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		id, reason, ok := strings.Cut(line, " | ")
		id = strings.Join(strings.Fields(id), " ")
		if !ok || strings.TrimSpace(reason) == "" || len(strings.Fields(id)) != 2 {
			t.Errorf("%s:%d: want \"METHOD /api/path | reason\", got %q", path, n+1, line)
			continue
		}
		if _, dup := out[id]; dup {
			t.Errorf("%s:%d: %s listed twice", path, n+1, id)
		}
		out[id] = reason
	}
	return out
}

func TestEveryRouteDeclaresKeys(t *testing.T) {
	// The list only shrinks: a listed route that now declares fails below, and a new route declares from the start.
	undeclared := readRouteList(t, undeclaredPath)
	mounted := map[string]bool{}
	for _, s := range buildRoutePolicy(t) {
		id := s.method + " " + s.path
		mounted[id] = true
		_, listed := undeclared[id]
		switch {
		case s.decl == nil && !listed:
			t.Errorf("%s declares no keys: wrap its gate in Route(authz.Decl, gate)", id)
		case s.decl != nil && listed:
			t.Errorf("%s declares %s but is still in %s: drop the line (the list only shrinks)", id, s.decl, undeclaredPath)
		}
	}
	for id := range undeclared {
		if !mounted[id] {
			t.Errorf("%s lists %s, which is not mounted", undeclaredPath, id)
		}
	}
}

// TestEventScopedObjectRoutes keeps testdata/routes.event-objects: every declared route checked at an event that also
// names another object in its path (a page, a form, a team, a secret, a user). The enforcement (P2) must make each of
// their use cases check that the object belongs to that event; the list is the checklist. Regenerate with -update.
func TestEventScopedObjectRoutes(t *testing.T) {
	var lines []string
	for _, s := range buildRoutePolicy(t) {
		if s.decl == nil {
			continue
		}
		kind, event := s.decl.Scope.Kind(), s.decl.Scope.Param()
		if kind == "tenant" || kind == "object" && strings.Contains(s.path, "/events/:id/") {
			event = "id"
		}
		if event == "" {
			continue
		}
		var objects []string
		for _, part := range strings.Split(s.path, "/") {
			if strings.HasPrefix(part, ":") && part != ":"+event {
				objects = append(objects, part)
			}
		}
		if kind == "object" {
			objects = append(objects, string(s.decl.Scope))
		}
		if len(objects) == 0 {
			continue
		}
		lines = append(lines, fmt.Sprintf("%-6s %s | %s | %s", s.method, s.path, s.decl.Scope, strings.Join(objects, ",")))
	}
	got := "# Declared routes checked at an event that also address another object (TestEventScopedObjectRoutes).\n" +
		"# P2: each use case must check that the object belongs to the event. METHOD path | scope | objects\n" +
		strings.Join(lines, "\n") + "\n"
	if *updateGolden {
		if err := os.WriteFile(eventObjectsPath, []byte(got), 0o644); err != nil {
			t.Fatal(err)
		}
		return
	}
	want, err := os.ReadFile(eventObjectsPath)
	if err != nil {
		t.Fatalf("read %s: %v (run with -update to create it)", eventObjectsPath, err)
	}
	if string(want) != got {
		t.Errorf("%s is stale: run go test -run TestEventScopedObjectRoutes -update and review the diff", eventObjectsPath)
	}
}

// The probe sees through Route: a permission gate is a gate, and anything else passed as legacy comes back to be
// recorded as a layer (and failed by buildRoutePolicy).
func TestProbeTellsAGateFromAnotherCheckInsideRoute(t *testing.T) {
	decl := authz.AnyOf(authz.SourcePlatform, authz.UsersList)
	gate, d, legacy, _ := probe(probeProtector{}.Route(decl, probeProtector{}.RequirePermission(rbac.PermUsersRead)))
	if gate == nil || *gate != rbac.PermUsersRead || d == nil || legacy != nil {
		t.Errorf("Route around a gate: gate %v decl %v legacy set %v", gate, d, legacy != nil)
	}
	check := func(c *gin.Context) { c.Next() }
	gate, d, legacy, _ = probe(probeProtector{}.Route(decl, check))
	if gate != nil || d == nil || legacy == nil {
		t.Errorf("Route around another check: gate %v decl %v legacy set %v", gate, d, legacy != nil)
	}
	gate, d, legacy, _ = probe(probeProtector{}.Route(authz.PublicRoute(), nil))
	if gate != nil || d == nil || legacy != nil {
		t.Errorf("Route without a gate: gate %v decl %v legacy set %v", gate, d, legacy != nil)
	}
}
