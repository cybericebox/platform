package middleware_test

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"

	"github.com/cybericebox/platform/backend/internal/config"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/middleware"
)

func newRouter(domain string) *gin.Engine {
	hosts := config.HostsConfig{Root: domain, API: "api." + domain, ID: "id." + domain, Admin: "admin." + domain, Exercises: "exercises." + domain, EventDomain: domain}
	gin.SetMode(gin.TestMode)
	r := gin.New()
	r.Use(middleware.HandleCORSMiddleWare(hosts))
	r.GET("/api/auth/me", func(c *gin.Context) { c.Status(http.StatusOK) })
	r.POST("/api/auth/sign-out", func(c *gin.Context) { c.Status(http.StatusOK) })
	return r
}

func TestHandle_NoOrigin_PassesThrough(t *testing.T) {
	r := newRouter("example.test")
	req := httptest.NewRequest(http.MethodGet, "/api/auth/me", nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200", w.Code)
	}
	if w.Header().Get("Access-Control-Allow-Origin") != "" {
		t.Fatalf("Access-Control-Allow-Origin should be unset for a no-Origin request")
	}
}

func TestHandle_AllowedApexOrigin(t *testing.T) {
	r := newRouter("example.test")
	req := httptest.NewRequest(http.MethodGet, "/api/auth/me", nil)
	req.Header.Set("Origin", "https://example.test")
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200", w.Code)
	}
	if got := w.Header().Get("Access-Control-Allow-Origin"); got != "https://example.test" {
		t.Fatalf("Access-Control-Allow-Origin = %q, want the echoed apex origin", got)
	}
	if w.Header().Get("Access-Control-Allow-Credentials") != "true" {
		t.Fatalf("Access-Control-Allow-Credentials must be true")
	}
	if w.Header().Get("Vary") != "Origin" {
		t.Fatalf("Vary: Origin must be set")
	}
}

func TestHandle_AllowedSubdomainOrigin(t *testing.T) {
	for _, sub := range []string{"id", "admin", "event-tag-1"} {
		r := newRouter("example.test")
		req := httptest.NewRequest(http.MethodGet, "/api/auth/me", nil)
		req.Header.Set("Origin", "https://"+sub+".example.test")
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)

		if got := w.Header().
			Get("Access-Control-Allow-Origin"); got != "https://"+sub+".example.test" {
			t.Fatalf("subdomain %q: Access-Control-Allow-Origin = %q, want it echoed", sub, got)
		}
	}
}

func TestHandle_RejectsOffPlatformOrigin(t *testing.T) {
	r := newRouter("example.test")
	req := httptest.NewRequest(http.MethodPost, "/api/auth/sign-out", nil)
	req.Header.Set("Origin", "https://evil-example.test")
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusForbidden {
		t.Fatalf("status = %d, want 403 for an off-platform Origin", w.Code)
	}
}

func TestHandle_RejectsHTTPOrigin(t *testing.T) {
	r := newRouter("example.test")
	req := httptest.NewRequest(http.MethodGet, "/api/auth/me", nil)
	req.Header.Set("Origin", "http://example.test")
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusForbidden {
		t.Fatalf("status = %d, want 403 for a non-https Origin", w.Code)
	}
}

func TestHandle_Preflight(t *testing.T) {
	r := newRouter("example.test")
	req := httptest.NewRequest(http.MethodOptions, "/api/auth/sign-out", nil)
	req.Header.Set("Origin", "https://id.example.test")
	req.Header.Set("Access-Control-Request-Method", "POST")
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusNoContent {
		t.Fatalf("preflight status = %d, want 204", w.Code)
	}
	if got := w.Header().Get("Access-Control-Allow-Methods"); got == "" {
		t.Fatalf("Access-Control-Allow-Methods must be set on preflight")
	}
	if got := w.Header().Get("Access-Control-Max-Age"); got == "" {
		t.Fatalf("Access-Control-Max-Age must be set on preflight")
	}
}

// TestHandle_PreflightAllowsFrontendRequestHeaders: every non-safelisted request header a frontend sends from
// the browser must be allowed, or the browser blocks the request before it reaches the API (khctf 2026-10-26:
// flag submissions carry Idempotency-Key and every one of them was blocked).
func TestHandle_PreflightAllowsFrontendRequestHeaders(t *testing.T) {
	for _, header := range []string{"Content-Type", "Idempotency-Key", "X-Live-Screen-Token", "If-Match"} {
		r := newRouter("example.test")
		req := httptest.NewRequest(http.MethodOptions, "/api/auth/sign-out", nil)
		req.Header.Set("Origin", "https://event-tag-1.example.test")
		req.Header.Set("Access-Control-Request-Method", "POST")
		req.Header.Set("Access-Control-Request-Headers", strings.ToLower(header))
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)

		allowed := false
		for _, name := range strings.Split(w.Header().Get("Access-Control-Allow-Headers"), ",") {
			if strings.EqualFold(strings.TrimSpace(name), header) {
				allowed = true
			}
		}
		if !allowed {
			t.Fatalf("preflight does not allow %q: Access-Control-Allow-Headers = %q",
				header, w.Header().Get("Access-Control-Allow-Headers"))
		}
	}
}

// TestHandle_ExposesSignInURLAndContentDisposition: cross-origin JS can only
// read response headers listed here — the sign-in redirect URL and the
// export archive filename (Content-Disposition).
func TestHandle_ExposesSignInURLAndContentDisposition(t *testing.T) {
	r := newRouter("example.test")
	req := httptest.NewRequest(http.MethodGet, "/api/auth/me", nil)
	req.Header.Set("Origin", "https://admin.example.test")
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if got := w.Header().Get("Access-Control-Expose-Headers"); got != "X-Sign-In-URL, Content-Disposition, Retry-After, X-Request-ID, X-Next-Cursor, ETag" {
		t.Fatalf("Access-Control-Expose-Headers = %q, want %q", got, "X-Sign-In-URL, Content-Disposition, Retry-After, X-Request-ID, X-Next-Cursor, ETag")
	}
}

// Every event site is answered alike, whether an event has its tag or not: the existence is judged in one place (the
// tenant resolver). A reserved label and a foreign origin stay 403.
func TestHandleCORS_EverySiteAlikeReservedAndForeignRefused(t *testing.T) {
	hosts := config.HostsConfig{Root: "example.test", API: "api.example.test", ID: "id.example.test", Admin: "admin.example.test",
		Exercises: "exercises.example.test", EventDomain: "events.example.test", ExtraReservedTags: []string{"labs"}}
	gin.SetMode(gin.TestMode)
	r := gin.New()
	r.Use(middleware.HandleCORS(middleware.OriginPolicy{Hosts: hosts}))
	r.GET("/api/events/self/public-info", func(c *gin.Context) { c.Status(http.StatusOK) })
	for origin, want := range map[string]int{
		"https://alive1.events.example.test": http.StatusOK,
		"https://gone22.events.example.test": http.StatusOK,
		"https://labs.events.example.test":   http.StatusForbidden,
		"https://evil.test":                  http.StatusForbidden,
	} {
		req := httptest.NewRequest(http.MethodGet, "/api/events/self/public-info", nil)
		req.Header.Set("Origin", origin)
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		if w.Code != want {
			t.Errorf("origin %s: status = %d, want %d", origin, w.Code, want)
		}
	}
}
