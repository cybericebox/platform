package routerights_test

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"

	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/routerights"
	secondFactorModel "github.com/cybericebox/platform/backend/internal/model/secondFactor"
)

// Whoever is asked to confirm is told what: a route that asks has the code of its action.
func TestEveryConfirmationNamesItsAction(t *testing.T) {
	for route, when := range routerights.Confirmations() {
		if when == routerights.ConfirmNever {
			continue
		}
		if method, path, _ := strings.Cut(route, " "); routerights.ActionOf(method, path) == "" {
			t.Errorf("%s asks a confirmation without the code of its action", route)
		}
	}
}

func TestTheRefusalCarriesTheAction(t *testing.T) {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	r.Use(response.WithErrorHandler, routerights.NameConfirmation)
	refuse := func(c *gin.Context) { response.AbortWithError(c, secondFactorModel.ErrStepUpRequired.Err()) }
	r.DELETE("/api/infrastructure/agents/:agentID", refuse)
	r.DELETE("/api/unlisted", refuse)
	for path, want := range map[string]string{"/api/infrastructure/agents/1": "agent.delete", "/api/unlisted": ""} {
		w := httptest.NewRecorder()
		r.ServeHTTP(w, httptest.NewRequest(http.MethodDelete, path, nil))
		var body struct {
			Status struct {
				Code    int
				Context map[string]string
			}
		}
		if err := json.Unmarshal(w.Body.Bytes(), &body); err != nil {
			t.Fatal(err)
		}
		if w.Code != http.StatusUnauthorized || body.Status.Context[routerights.ActionContext] != want {
			t.Errorf("%s: %d %s, want the action %q", path, w.Code, w.Body.String(), want)
		}
	}
}
