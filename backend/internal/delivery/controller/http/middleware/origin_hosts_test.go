package middleware_test

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"

	"github.com/cybericebox/platform/backend/internal/config"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/middleware"
)

// The browser checks do not ask whether an event exists, so what keeps other components out of the API is the list of
// reserved labels and the one-label rule: both hold in CORS and in the origin guard.
func TestReservedAndTwoLabelHostsAreRefused(t *testing.T) {
	gin.SetMode(gin.TestMode)
	policy := middleware.OriginPolicy{Hosts: config.HostsConfig{Root: "example.test", API: "api.example.test", ID: "id.example.test",
		Admin: "admin.example.test", Exercises: "exercises.example.test", EventDomain: "events.example.test",
		ExtraReservedTags: []string{"labs"}}}
	for name, check := range map[string]gin.HandlerFunc{
		"cors":         middleware.HandleCORS(policy),
		"origin guard": middleware.OriginGuardWith(policy),
	} {
		r := gin.New()
		r.Use(check)
		r.POST("/x", func(c *gin.Context) { c.Status(http.StatusOK) })
		for origin, want := range map[string]int{
			"https://ctf.events.example.test":        http.StatusOK,
			"https://labs.events.example.test":       http.StatusForbidden,
			"https://web-1.labs.events.example.test": http.StatusForbidden,
			"https://a.ctf.events.example.test":      http.StatusForbidden,
		} {
			req := httptest.NewRequest(http.MethodPost, "/x", nil)
			req.Header.Set("Origin", origin)
			req.Header.Set("Content-Type", "application/json")
			w := httptest.NewRecorder()
			r.ServeHTTP(w, req)
			if w.Code != want {
				t.Errorf("%s, %s: %d, want %d", name, origin, w.Code, want)
			}
		}
	}
}
