package middleware_test

import (
	"io/fs"
	"net/http"
	"net/http/httptest"
	"os"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"

	"github.com/cybericebox/platform/backend/internal/config"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/middleware"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
)

// A file is first loaded by a plain <img> (no Origin) and then by a cross-origin request of the same address: the
// first answer must already say that it varies by Origin, or the browser serves it from its cache and blocks it.
func TestEveryAnswerVariesByOrigin(t *testing.T) {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	r.Use(middleware.HandleCORS(middleware.OriginPolicy{Hosts: config.HostsConfig{Root: "example.test", Admin: "admin.example.test"}}))
	r.GET("/api/file", func(c *gin.Context) { c.Status(http.StatusOK) })
	r.GET("/api/fresh", func(c *gin.Context) { response.AbortWithETagData(c, "x", time.Minute) })
	r.GET("/api/public", func(c *gin.Context) { response.AbortWithPublicETagData(c, "x", time.Minute) })
	for _, path := range []string{"/api/file", "/api/fresh", "/api/public"} {
		for _, origin := range []string{"", "https://admin.example.test", "https://evil.test"} {
			req := httptest.NewRequest(http.MethodGet, path, nil)
			if origin != "" {
				req.Header.Set("Origin", origin)
			}
			w := httptest.NewRecorder()
			r.ServeHTTP(w, req)
			if vary := strings.Join(w.Header().Values("Vary"), ", "); !strings.Contains(vary, "Origin") {
				t.Errorf("%s from %q: Vary = %q", path, origin, vary)
			}
			want := ""
			if origin == "https://admin.example.test" {
				want = origin
			}
			if got := w.Header().Get("Access-Control-Allow-Origin"); got != want {
				t.Errorf("%s from %q: Access-Control-Allow-Origin = %q", path, origin, got)
			}
		}
	}
}

// ctx.Header("Vary", ...) replaces what the CORS layer put there, so every such line of the HTTP layer names Origin.
func TestNoHandlerDropsOriginFromVary(t *testing.T) {
	sets := regexp.MustCompile(`(Header\(\)\.Set|\.Header)\("Vary", "([^"]*)"\)`)
	root := os.DirFS("..")
	found := 0
	err := fs.WalkDir(root, ".", func(path string, entry fs.DirEntry, err error) error {
		if err != nil || entry.IsDir() || !strings.HasSuffix(path, ".go") || strings.HasSuffix(path, "_test.go") {
			return err
		}
		body, err := fs.ReadFile(root, path)
		for _, m := range sets.FindAllStringSubmatch(string(body), -1) {
			found++
			if !strings.Contains(m[2], "Origin") {
				t.Errorf("%s: Vary %q drops Origin", path, m[2])
			}
		}
		return err
	})
	if err != nil || found == 0 {
		t.Fatalf("walked %d lines: %v", found, err)
	}
}
