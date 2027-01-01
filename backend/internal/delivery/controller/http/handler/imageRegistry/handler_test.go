package imageRegistry

import (
	"bytes"
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/authz"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	imageRegistryUseCase "github.com/cybericebox/platform/backend/internal/useCase/imageRegistry"
)

type fakeUseCase struct {
	checks            int
	availabilityEvent uuid.UUID
}

func (f *fakeUseCase) view() imageRegistryUseCase.SettingsView {
	return imageRegistryUseCase.SettingsView{Configured: true, Provider: "dockerhub", Repository: "acme/platform"}
}

func (f *fakeUseCase) GetImageRegistrySettings(context.Context) (imageRegistryUseCase.SettingsView, error) {
	return f.view(), nil
}

func (f *fakeUseCase) CheckPlatformRegistry(context.Context) (imageRegistryUseCase.SettingsView, error) {
	f.checks++
	v := f.view()
	at := time.Date(2026, 10, 18, 12, 0, 0, 0, time.UTC)
	v.PushCheck = imageRegistryUseCase.CheckView{State: "broken", CheckedAt: &at, Reason: "unauthorized", AttemptedAt: &at, Failure: "unreachable"}
	return v, nil
}

// fakeProt grants a fixed permission set and refuses the rest with 403.
type fakeProt struct{ granted map[rbac.Permission]bool }

func (p fakeProt) RequirePermission(required rbac.Permission) gin.HandlerFunc {
	return func(ctx *gin.Context) {
		if !p.granted[required] {
			ctx.AbortWithStatus(http.StatusForbidden)
			return
		}
		ctx.Next()
	}
}

func newEngine(uc IUseCase, granted ...rbac.Permission) *gin.Engine {
	gin.SetMode(gin.TestMode)
	engine := gin.New()
	engine.Use(response.WithErrorHandler)
	g := map[rbac.Permission]bool{}
	for _, p := range granted {
		g[p] = true
	}
	New(uc, fakeProt{granted: g}).Init(engine.Group("api"))
	return engine
}

func do(engine *gin.Engine, method, path, body string) *httptest.ResponseRecorder {
	w := httptest.NewRecorder()
	req := httptest.NewRequest(method, path, bytes.NewBufferString(body))
	req.Header.Set("Content-Type", "application/json")
	engine.ServeHTTP(w, req)
	return w
}

func TestRouteGates(t *testing.T) {
	routes := []struct {
		method, path string
		perm         rbac.Permission
	}{
		{http.MethodGet, "/api/settings/image-registry", rbac.PermPlatformSettingsRead},
		{http.MethodPost, "/api/settings/image-registry/check", rbac.PermPlatformSettingsWrite},
	}
	for _, r := range routes {
		if w := do(newEngine(&fakeUseCase{}), r.method, r.path, ""); w.Code != http.StatusForbidden {
			t.Errorf("%s %s without permission: %d", r.method, r.path, w.Code)
		}
		other := rbac.PermPlatformSettingsRead
		if r.perm == rbac.PermPlatformSettingsRead {
			other = rbac.PermPlatformSettingsWrite
		}
		if w := do(newEngine(&fakeUseCase{}, other), r.method, r.path, ""); w.Code != http.StatusForbidden {
			t.Errorf("%s %s with %s only: %d", r.method, r.path, other, w.Code)
		}
		if w := do(newEngine(&fakeUseCase{}, r.perm), r.method, r.path, ""); w.Code != http.StatusOK {
			t.Errorf("%s %s with %s: %d %s", r.method, r.path, r.perm, w.Code, w.Body)
		}
	}
}

// The registry is set by the environment only: no request can change it, ask with a key or remove it.
func TestNoRouteChangesTheRegistry(t *testing.T) {
	engine := newEngine(&fakeUseCase{}, rbac.PermPlatformSettingsRead, rbac.PermPlatformSettingsWrite)
	for _, r := range [][2]string{
		{http.MethodPut, "/api/settings/image-registry"}, {http.MethodDelete, "/api/settings/image-registry"},
		{http.MethodPost, "/api/settings/image-registry"}, {http.MethodPost, "/api/settings/image-registry/repositories"},
	} {
		if w := do(engine, r[0], r[1], `{}`); w.Code != http.StatusNotFound {
			t.Errorf("%s %s: %d", r[0], r[1], w.Code)
		}
	}
}

func TestCheckNowReturnsTheResultWithoutATokenField(t *testing.T) {
	uc := &fakeUseCase{}
	engine := newEngine(uc, rbac.PermPlatformSettingsWrite)
	w := do(engine, http.MethodPost, "/api/settings/image-registry/check", "")
	if w.Code != http.StatusOK || uc.checks != 1 {
		t.Fatalf("check: %d %s", w.Code, w.Body)
	}
	for _, want := range []string{
		`"PushCheck":{"State":"broken","CheckedAt":"2026-10-18T12:00:00Z","Reason":"unauthorized","AttemptedAt":"2026-10-18T12:00:00Z","Failure":"unreachable"}`,
		`"PullCheck":{"State":"","CheckedAt":null,"Reason":"","AttemptedAt":null,"Failure":""}`,
	} {
		if !strings.Contains(w.Body.String(), want) {
			t.Fatalf("body %s lacks %s", w.Body, want)
		}
	}
}

// Route mirrors protection.Route: the declaration decides nothing, the legacy gate runs unchanged.
func (p fakeProt) Route(_ authz.Decl, legacy gin.HandlerFunc) gin.HandlerFunc {
	return func(c *gin.Context) {
		if legacy != nil {
			legacy(c)
		}
	}
}
