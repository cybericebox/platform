package protection_test

import (
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/config"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/protection"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	authModel "github.com/cybericebox/platform/backend/internal/model/auth"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	authUseCase "github.com/cybericebox/platform/backend/internal/useCase/auth"
)

const (
	eventOrigin = "https://ctf.example.test"
	otherOrigin = "https://other.example.test"
	idOrigin    = "https://id.example.test"
)

var sessionEvent = uuid.Must(uuid.FromString("01920000-0000-7000-8000-000000000001"))

type eventRun struct {
	// silent gates the route with a public-optional permission; signedIn then reports whether the handler saw a caller.
	silent   bool
	method   string
	template string
	path     string
	origin   string
	// pending: the unfinished account has not yet taken its step.
	pending bool
}

func (run eventRun) do(t *testing.T) (*httptest.ResponseRecorder, bool) {
	t.Helper()
	gin.SetMode(gin.TestMode)
	uc := &fakeUseCase{
		reissue: "new-cookie",
		sessionResult: &authUseCase.SessionAuthResult{Claims: authModel.AuthClaims{
			SessionID: uuid.Must(uuid.NewV7()), UserID: uuid.Must(uuid.NewV7()), Role: rbac.RoleUser,
			EventID: sessionEvent, EventTag: "ctf", ProfileUnfinished: run.pending, EventStepPending: run.pending,
		}},
	}
	p := newProt(uc)
	r := gin.New()
	r.Use(response.WithErrorHandler)
	permission := rbac.PermSelf
	if run.silent {
		permission = rbac.PermEventContentRead
	}
	signedIn := false
	r.Handle(run.method, run.template, p.RequirePermission(permission), func(c *gin.Context) {
		_, signedIn = rbac.CurrentUserSessionFromContext(c.Request.Context())
		c.Status(http.StatusOK)
	})
	req := httptest.NewRequest(run.method, run.path, strings.NewReader(""))
	req.AddCookie(&http.Cookie{Name: authModel.SessionCookie, Value: "whatever"})
	if run.origin != "" {
		req.Header.Set("Origin", run.origin)
	}
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	return w, signedIn
}

// concrete fills a route template: :id is the given event, every other parameter some id.
func concrete(template string, event uuid.UUID) string {
	parts := strings.Split(template, "/")
	for i, part := range parts {
		switch {
		case part == ":id" && strings.HasPrefix(template, "/api/events/:id/"):
			parts[i] = event.String()
		case strings.HasPrefix(part, ":"):
			parts[i] = uuid.Must(uuid.NewV7()).String()
		}
	}
	return strings.Join(parts, "/")
}

// refusedAs asserts one of the two refusals and that the cookie survived it.
func refusedAs(t *testing.T, name string, w *httptest.ResponseRecorder, status int, message string) {
	t.Helper()
	if w.Code != status || !strings.Contains(w.Body.String(), message) {
		t.Errorf("%s: want %d %q, got %d %s", name, status, message, w.Code, w.Body.String())
	}
	if c := findCookie(w, authModel.SessionCookie); c != nil {
		t.Errorf("%s: the session cookie must be left alone, got %v", name, c)
	}
}

const (
	messageRoute     = "Not available with an event entry code"
	messageElsewhere = "Sign in with your account"
)

// Every listed route opens from the event site and refuses everywhere else.
func TestEventSession_ListedRoutes(t *testing.T) {
	for _, route := range protection.EventSessionRoutes() {
		method, template, _ := strings.Cut(route, " ")
		rule := protection.EventSessionRoute(method, template)
		run := eventRun{method: method, template: template, path: concrete(template, sessionEvent), origin: eventOrigin}
		if w, signedIn := run.do(t); w.Code != http.StatusOK || !signedIn {
			t.Errorf("%s from the event site: %d %s", route, w.Code, w.Body.String())
		} else if findCookie(w, protection.SignedInHintCookie) != nil {
			t.Errorf("%s: an event session must not set the signed-in hint", route)
		}
		if rule == "any" {
			continue
		}
		for _, origin := range []string{otherOrigin, idOrigin, "null"} {
			run.origin = origin
			w, _ := run.do(t)
			refusedAs(t, route+" from "+origin, w, http.StatusUnauthorized, messageElsewhere)
		}
		run.origin = ""
		w, _ := run.do(t)
		if rule == "event" {
			// A download link sends no Origin: the path names the event.
			if w.Code != http.StatusOK {
				t.Errorf("%s without Origin: %d %s", route, w.Code, w.Body.String())
			}
		} else {
			refusedAs(t, route+" without Origin", w, http.StatusUnauthorized, messageElsewhere)
		}
	}
}

func TestEventSession_AnotherEventInThePath(t *testing.T) {
	template := "/api/events/:id/teams/mine"
	run := eventRun{method: http.MethodGet, template: template, path: concrete(template, uuid.Must(uuid.NewV7())), origin: eventOrigin}
	w, _ := run.do(t)
	refusedAs(t, "other event from the own site", w, http.StatusForbidden, messageRoute)
	run.origin = otherOrigin
	w, _ = run.do(t)
	refusedAs(t, "other event from its site", w, http.StatusUnauthorized, messageElsewhere)
	run.origin, run.path = "", "/api/events/not-an-id/teams/mine"
	w, _ = run.do(t)
	refusedAs(t, "no event id", w, http.StatusUnauthorized, messageElsewhere)
}

func TestEventSession_SiteQueryNamesNoOtherSite(t *testing.T) {
	for _, query := range []string{"?site=id", "?site=admin", "?site=event&event=" + uuid.Must(uuid.NewV7()).String(), "?event=x"} {
		run := eventRun{method: http.MethodGet, template: "/api/notifications/inbox", path: "/api/notifications/inbox" + query, origin: eventOrigin}
		w, _ := run.do(t)
		refusedAs(t, query, w, http.StatusForbidden, messageRoute)
	}
	own := eventRun{method: http.MethodGet, template: "/api/notifications/inbox", path: "/api/notifications/inbox?site=event&event=" + sessionEvent.String(), origin: eventOrigin}
	if w, _ := own.do(t); w.Code != http.StatusOK {
		t.Errorf("own site named: %d %s", w.Code, w.Body.String())
	}
}

// What an event session must never reach, even from its own event site.
func TestEventSession_RefusedRoutes(t *testing.T) {
	routes := []string{
		"GET /api/auth/account", "DELETE /api/auth/account", "GET /api/auth/account/export", "PATCH /api/auth/account/profile",
		"POST /api/auth/account/email", "POST /api/auth/password/change", "POST /api/auth/passkeys/registration/begin",
		"DELETE /api/auth/passkeys/:id", "POST /api/auth/totp/begin", "DELETE /api/auth/totp", "POST /api/auth/recovery-codes",
		"GET /api/auth/sessions", "DELETE /api/auth/sessions", "POST /api/auth/google/link", "POST /api/auth/step-up",
		"GET /api/auth/access", "PUT /api/notifications/settings/user", "POST /api/notifications/inbox/:id/resolve",
		"GET /api/events/:id/manage/participants", "POST /api/events/:id/manage/participants/:userID/approve",
		"PATCH /api/events/:id", "DELETE /api/events/:id", "POST /api/events", "GET /api/users", "GET /api/exercises",
		"POST /api/assistant/sessions", "GET /api/admin/dashboard",
	}
	for _, route := range routes {
		method, template, _ := strings.Cut(route, " ")
		run := eventRun{method: method, template: template, path: concrete(template, sessionEvent), origin: eventOrigin}
		w, _ := run.do(t)
		refusedAs(t, route, w, http.StatusForbidden, messageRoute)
		run.origin = idOrigin
		w, _ = run.do(t)
		refusedAs(t, route+" from the ID site", w, http.StatusUnauthorized, messageElsewhere)
	}
}

// An open stream of an event session ends once the session stops being valid; a normal session's is left alone.
func TestEventSession_StreamEndsWhenTheSessionDies(t *testing.T) {
	gin.SetMode(gin.TestMode)
	for name, eventID := range map[string]uuid.UUID{"event session": sessionEvent, "normal session": uuid.Nil} {
		for _, route := range protection.EventSessionStreams() {
			method, template, _ := strings.Cut(route, " ")
			uc := &fakeUseCase{sessionResult: &authUseCase.SessionAuthResult{Claims: authModel.AuthClaims{
				SessionID: uuid.Must(uuid.NewV7()), UserID: uuid.Must(uuid.NewV7()), Role: rbac.RoleUser,
				EventID: eventID, EventTag: "ctf",
			}}}
			p := protection.New(protection.Dependencies{UseCase: uc, StreamRecheck: time.Millisecond,
				Config: config.AuthConfig{Hosts: config.HostsConfig{Root: "example.test", ID: "id.example.test", EventDomain: "example.test"}}})
			r := gin.New()
			ended := false
			r.Handle(method, template, p.RequirePermission(rbac.PermSelf), func(c *gin.Context) {
				// The session dies while the stream is open (before the first recheck can be the gate's own load).
				uc.die(authModel.ErrAuthInvalidSession.Err())
				select {
				case <-c.Request.Context().Done():
					ended = true
				case <-time.After(200 * time.Millisecond):
				}
			})
			req := httptest.NewRequest(method, concrete(template, sessionEvent), nil)
			req.AddCookie(&http.Cookie{Name: authModel.SessionCookie, Value: "whatever"})
			req.Header.Set("Origin", eventOrigin)
			r.ServeHTTP(httptest.NewRecorder(), req)
			if want := eventID != uuid.Nil; ended != want {
				t.Errorf("%s, %s: stream ended %v, want %v", name, route, ended, want)
			}
		}
	}
}

// Until the name is given and the documents accepted, the session reaches that step and sign-out, nothing else.
func TestEventSession_StepPending(t *testing.T) {
	step := protection.EventStepRoutes()
	routes := append(protection.EventSessionRoutes(), "GET /api/auth/account", "GET /api/events/:id/manage/participants")
	for _, route := range routes {
		method, template, _ := strings.Cut(route, " ")
		run := eventRun{method: method, template: template, path: concrete(template, sessionEvent), origin: eventOrigin, pending: true}
		w, signedIn := run.do(t)
		if slices.Contains(step, route) {
			if w.Code != http.StatusOK || !signedIn {
				t.Errorf("%s is the step: %d %s", route, w.Code, w.Body.String())
			}
			continue
		}
		refusedAs(t, route+" before the step", w, http.StatusForbidden, "Finish your name and consent first")
		run.silent = true
		if w, signedIn = run.do(t); w.Code != http.StatusOK || signedIn {
			t.Errorf("%s as a public page before the step: want anonymous, got %d signed in %v", route, w.Code, signedIn)
		}
	}
	for _, route := range step {
		if method, template, _ := strings.Cut(route, " "); protection.EventSessionRoute(method, template) == "refused" {
			t.Errorf("%s is a step route but closed to event sessions", route)
		}
	}
}

// A public page outside the event session's routes is served as to an anonymous visitor.
func TestEventSession_PublicPageElsewhereIsAnonymous(t *testing.T) {
	for name, run := range map[string]eventRun{
		"other event": {template: "/api/events/:id/content/pages", path: concrete("/api/events/:id/content/pages", uuid.Must(uuid.NewV7())), origin: otherOrigin},
		"unlisted":    {template: "/api/events", path: "/api/events", origin: eventOrigin},
	} {
		run.silent, run.method = true, http.MethodGet
		w, signedIn := run.do(t)
		if w.Code != http.StatusOK || signedIn {
			t.Errorf("%s: want an anonymous 200, got %d signed in %v", name, w.Code, signedIn)
		}
		if findCookie(w, authModel.SessionCookie) != nil {
			t.Errorf("%s: the cookie must be left alone", name)
		}
	}
}
