package handler

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"

	"github.com/cybericebox/platform/backend/internal/authz/guard"
	"github.com/cybericebox/platform/backend/internal/config"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/protection"
	authModel "github.com/cybericebox/platform/backend/internal/model/auth"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
)

// The gate names who calls: a signed-in person, or nobody on a route open without a session.
func TestTheGatePutsTheCallerOnTheContext(t *testing.T) {
	gin.SetMode(gin.TestMode)
	auth := config.AuthConfig{SessionEncryptionKey: "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f"}
	prot := protection.New(protection.Dependencies{UseCase: signedIn{}, Config: auth, Access: guard.New(nil, nil)})
	router := gin.New()
	var kind guard.Kind
	var via guard.Via
	record := func(c *gin.Context) {
		caller, ok := guard.From(c.Request.Context())
		if !ok {
			t.Fatal("no caller on the context")
		}
		kind, via = caller.Kind(), caller.Via()
	}
	router.GET("own", prot.RequirePermission(rbac.PermSelf), record)
	router.GET("public", prot.RequirePermission(rbac.PermEventContentRead), record)

	ask := func(path string, signed bool) {
		req := httptest.NewRequest(http.MethodGet, path, nil)
		if signed {
			req.AddCookie(&http.Cookie{Name: authModel.SessionCookie, Value: "session"})
		}
		router.ServeHTTP(httptest.NewRecorder(), req)
	}
	ask("/own", true)
	if kind != guard.KindPerson || via != guard.ViaSite {
		t.Errorf("signed in: kind %d via %q", kind, via)
	}
	ask("/public", false)
	if kind != guard.KindAnonymous {
		t.Errorf("without a session: kind %d", kind)
	}
}
