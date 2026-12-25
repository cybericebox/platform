package handler

import (
	"os"
	"slices"
	"strings"
	"testing"

	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/protection"
)

const eventSessionPath = "testdata/routes.event-session"

// TestEventSessionRoutes pins what a session limited to one event (entry code) reaches: every mounted route with its
// rule. A new route shows up here as "refused"; opening one is a change of this file. -update rewrites it.
func TestEventSessionRoutes(t *testing.T) {
	var b strings.Builder
	b.WriteString("# What an event-only session may reach (protection/event_session.go). Generated: go test ./internal/delivery/controller/http/handler -run TestEventSessionRoutes -update\n")
	mounted := map[string]bool{}
	for _, s := range buildRoutePolicy(t) {
		mounted[s.method+" "+s.path] = true
		rule := protection.EventSessionRoute(s.method, s.path)
		b.WriteString(s.method + " " + s.path + " | " + rule + "\n")
		if rule == "refused" {
			continue
		}
		if strings.HasSuffix(s.path, "/live") && !slices.Contains(protection.EventSessionStreams(), s.method+" "+s.path) {
			t.Errorf("%s %s is a stream open to event sessions but is not rechecked (eventSessionStreams)", s.method, s.path)
		}
		// An open route passes the permission gate, or the rule would never run.
		if len(s.gates) == 0 {
			t.Errorf("%s %s is listed for event sessions but has no permission gate", s.method, s.path)
		}
	}
	listed := protection.EventSessionRoutes()
	slices.Sort(listed)
	for _, route := range listed {
		if !mounted[route] {
			t.Errorf("%s is listed for event sessions but not mounted", route)
		}
	}
	if *updateGolden {
		if err := os.WriteFile(eventSessionPath, []byte(b.String()), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	want, err := os.ReadFile(eventSessionPath)
	if err != nil {
		t.Fatalf("read %s: %v (run with -update to create it)", eventSessionPath, err)
	}
	if string(want) != b.String() {
		t.Errorf("the routes an event-only session reaches differ from %s: review, then run with -update", eventSessionPath)
	}
}

// A sign-in by entry code opens one event and nothing else: it asks for no second factor, so it must reach neither
// the account (ID) nor the platform panels.
func TestEventSessionReachesNeitherTheAccountNorThePanels(t *testing.T) {
	allowed := []string{"GET /api/auth/me", "POST /api/auth/sign-out"}
	for _, route := range protection.EventSessionRoutes() {
		_, path, _ := strings.Cut(route, " ")
		if slices.Contains(allowed, route) {
			continue
		}
		for _, prefix := range []string{"/api/auth/", "/api/admin/", "/api/settings/", "/api/users", "/api/exercises", "/api/access/"} {
			if strings.HasPrefix(path, prefix) {
				t.Errorf("%s is open to an event-only session", route)
			}
		}
		if strings.HasPrefix(path, "/api/events/") && strings.Contains(path, "/manage") {
			t.Errorf("%s: an event-only session must not reach event management", route)
		}
	}
}
