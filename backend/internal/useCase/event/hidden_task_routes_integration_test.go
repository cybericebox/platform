package event_test

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/config"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/handler"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/protection"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/rightsRepo"
	authModel "github.com/cybericebox/platform/backend/internal/model/auth"
)

// A task of a module never shown answers every action exactly as a task that does not exist, and a person who takes no
// part is refused their participation, not answered with a failure.
func TestHiddenTaskAnswersAsMissing(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	gin.SetMode(gin.TestMode)
	hosts := config.HostsConfig{Root: "example.test", API: "api.example.test", ID: "id.example.test", Admin: "admin.example.test", Exercises: "exercises.example.test", EventDomain: "example.test"}
	auth := config.AuthConfig{SessionEncryptionKey: "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f", Hosts: hosts}
	build := func(user uuid.UUID) *gin.Engine {
		prot := protection.New(protection.Dependencies{UseCase: participantSession{id: user}, Config: auth, Rights: rightsRepo.New(f.db.Queries), Factors: rights.FactorsOff})
		engine := gin.New()
		engine.Use(gin.RecoveryWithWriter(nil), response.WithErrorHandler)
		handler.NewAPIHandler(wholeAPI{EventUseCase: f.uc}, prot, auth).Init(engine)
		return engine
	}
	ask := func(user uuid.UUID, method, path string) (int, string) {
		req := httptest.NewRequest(method, "/api/events/"+f.eventID.String()+path, strings.NewReader(`{"Answer":"ICE{x}","Device":"web"}`))
		req.Host = hosts.API
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Idempotency-Key", uuid.Must(uuid.NewV7()).String())
		req.AddCookie(&http.Cookie{Name: authModel.SessionCookie, Value: "session"})
		w := httptest.NewRecorder()
		build(user).ServeHTTP(w, req)
		return w.Code, w.Body.String()
	}
	_, err := f.db.Pool.Exec(ctx, `UPDATE event_exercises SET open_mode = 4 WHERE event_id = $1`, f.eventID)
	require.NoError(t, err)
	for _, route := range []struct{ method, path string }{
		{http.MethodPost, "submit"}, {http.MethodPost, "read"}, {http.MethodPost, "run-checks"}, {http.MethodPost, "open"},
		{http.MethodGet, "lab"}, {http.MethodPost, "lab/link"}, {http.MethodGet, "solves"},
	} {
		hiddenCode, hidden := ask(f.captainID, route.method, "/teams/challenges/"+f.staticChallenge.String()+"/"+route.path)
		missingCode, missing := ask(f.captainID, route.method, "/teams/challenges/"+uuid.Must(uuid.NewV7()).String()+"/"+route.path)
		// Without an agent the link route refuses both before it looks at the task.
		if route.path != "lab/link" {
			require.Equal(t, http.StatusNotFound, missingCode, "%s: %s", route.path, missing)
		}
		require.Equal(t, missingCode, hiddenCode, "%s: %s", route.path, hidden)
		require.JSONEq(t, missing, hidden, route.path)
	}
	code, body := ask(f.ownerID, http.MethodGet, "/results/participation")
	require.Equal(t, http.StatusConflict, code, body)
	teamCode, team := ask(f.ownerID, http.MethodGet, "/results/team")
	require.Equal(t, teamCode, code)
	require.JSONEq(t, team, body, "the refusal of who takes no part, as on the team's results")
}
