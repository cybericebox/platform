package protection_test

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/authz"
	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/config"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/protection"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	authModel "github.com/cybericebox/platform/backend/internal/model/auth"
	secondFactorModel "github.com/cybericebox/platform/backend/internal/model/secondFactor"
	authUseCase "github.com/cybericebox/platform/backend/internal/useCase/auth"
)

// The gate asks a confirmation where the table says always, hands it to the use case where it says by case, and asks
// nothing elsewhere, though the right needs a second factor in all three.
func TestTheTableSaysWhichChangeIsConfirmed(t *testing.T) {
	gin.SetMode(gin.TestMode)
	event := uuid.Must(uuid.NewV7())
	for name, tc := range map[string]struct {
		method, route string
		byUseCase     bool
		want          int
	}{
		"always":                    {http.MethodPut, "/events/:id/manage/mail/smtp", false, http.StatusUnauthorized},
		"by case, not asked":        {http.MethodPatch, "/users/:userID/status", false, http.StatusOK},
		"by case, asked":            {http.MethodPatch, "/users/:userID/status", true, http.StatusUnauthorized},
		"never":                     {http.MethodPost, "/users/bulk/unblock", false, http.StatusOK},
		"never, asked by a mistake": {http.MethodPost, "/users/bulk/unblock", true, http.StatusOK},
	} {
		t.Run(name, func(t *testing.T) {
			uc := &stepUpUseCase{fakeUseCase: &fakeUseCase{sessionResult: &authUseCase.SessionAuthResult{Claims: authModel.AuthClaims{
				SessionID: uuid.Must(uuid.NewV7()), UserID: uuid.Must(uuid.NewV7())}}}}
			p := protection.New(protection.Dependencies{UseCase: uc, Config: config.AuthConfig{Authz: config.AuthzConfig{StepUpRequired: true}},
				Rights: allStore{}, Factors: rights.FactorsOff})
			r := gin.New()
			r.Use(response.WithErrorHandler)
			decl := authz.AnyOf(authz.SourcePlatform, authz.UsersStatusUpdate)
			if tc.route == "/events/:id/manage/mail/smtp" {
				decl = authz.AnyOf(authz.SourceEventParam("id"), authz.EventRead)
			}
			r.Handle(tc.method, tc.route, p.Route(decl, p.RequirePermission("self")), func(c *gin.Context) {
				if tc.byUseCase {
					if err := secondFactorModel.RequireConfirmation(c.Request.Context()); err != nil {
						response.AbortWithError(c, err)
						return
					}
				}
				c.Status(http.StatusOK)
			})
			req := httptest.NewRequest(tc.method, replaceID(tc.route, event), nil)
			req.AddCookie(&http.Cookie{Name: authModel.SessionCookie, Value: "session"})
			w := httptest.NewRecorder()
			r.ServeHTTP(w, req)
			if w.Code != tc.want {
				t.Fatalf("got %d, want %d; %s", w.Code, tc.want, w.Body.String())
			}
		})
	}
}
