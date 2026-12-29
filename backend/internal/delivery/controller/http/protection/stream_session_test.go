package protection_test

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/config"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/protection"
	authModel "github.com/cybericebox/platform/backend/internal/model/auth"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	authUseCase "github.com/cybericebox/platform/backend/internal/useCase/auth"
)

// An open stream asks again whether its session is still good: a dead one ends it, a database that cannot answer does not.
func TestStreamSession(t *testing.T) {
	gin.SetMode(gin.TestMode)
	for name, check := range map[string]struct {
		err  error
		good bool
	}{
		"still signed in":    {nil, true},
		"revoked":            {authModel.ErrAuthInvalidSession.Err(), false},
		"cannot find it out": {errors.New("no connection"), true},
	} {
		uc := &fakeUseCase{sessionResult: &authUseCase.SessionAuthResult{Claims: authModel.AuthClaims{UserID: uuid.Must(uuid.NewV7()), Role: rbac.RoleUser}}}
		p := protection.New(protection.Dependencies{UseCase: uc, Config: config.AuthConfig{}})
		ctx, _ := gin.CreateTestContext(httptest.NewRecorder())
		ctx.Request = httptest.NewRequest(http.MethodGet, "/", nil)
		ctx.Request.AddCookie(&http.Cookie{Name: authModel.SessionCookie, Value: "whatever"})
		good := p.StreamSession(ctx)
		if check.err != nil {
			uc.die(check.err)
		}
		if got := good(context.Background()); got != check.good {
			t.Errorf("%s: alive %v, want %v", name, got, check.good)
		}
	}
}
