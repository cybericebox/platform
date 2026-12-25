package exercise_test

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/config"
	exerciseHandler "github.com/cybericebox/platform/backend/internal/delivery/controller/http/handler/exercise"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/protection"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/exerciseRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/rightsRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/userRepo"
	authModel "github.com/cybericebox/platform/backend/internal/model/auth"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	secondFactorModel "github.com/cybericebox/platform/backend/internal/model/secondFactor"
	userModel "github.com/cybericebox/platform/backend/internal/model/user"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
	adminAuditUseCase "github.com/cybericebox/platform/backend/internal/useCase/adminAudit"
	authUseCase "github.com/cybericebox/platform/backend/internal/useCase/auth"
	"github.com/cybericebox/platform/backend/internal/useCase/exercise"
)

// catalogUC serves the handler with the exercise use case; what the first screen does not call stays unimplemented.
type catalogUC struct {
	unserved
	*exercise.ExerciseUseCase
}

// unserved sits one level deeper, so the use case wins where both have a method.
type unserved struct{ exerciseHandler.IUseCase }

// plainSession is a live session of one person.
type plainSession struct{ id uuid.UUID }

func (s plainSession) OpenSession(string) (authUseCase.SessionPass, error) {
	pass := authUseCase.SessionPass{}
	pass.Ticket.UserID = s.id
	return pass, nil
}
func (s plainSession) LoadCaller(context.Context, authUseCase.SessionPass) (authModel.AuthClaims, error) {
	return authModel.AuthClaims{UserID: s.id, SessionID: s.id, Role: "user"}, nil
}
func (plainSession) SessionAlive(authUseCase.SessionPass) bool                        { return true }
func (plainSession) ReissueCookie(authUseCase.SessionPass) (string, bool)             { return "", false }
func (plainSession) SignOut(context.Context, uuid.UUID) error                         { return nil }
func (plainSession) RecordAdminAction(context.Context, adminAuditUseCase.Entry) error { return nil }
func (plainSession) SnapshotTargets(context.Context, string, string) []adminAuditUseCase.StoredTarget {
	return nil
}
func (plainSession) StepUpState(context.Context, uuid.UUID) (secondFactorModel.StepUp, error) {
	return secondFactorModel.StepUp{}, nil
}

// A signed-in person with no module and no event opens the catalog: every request of its first screen answers 200 with
// nothing in it. Creating and reading one task stay closed.
func TestCatalogStartsEmptyForAPersonWithoutRights(t *testing.T) {
	gin.SetMode(gin.TestMode)
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	now := time.Now().UTC()
	person := uuid.Must(uuid.NewV7())
	_, err := userRepo.New(db.Queries).Create(ctx, userModel.NewIncompleteUser(person, "plain@catalog.test", now))
	require.NoError(t, err)
	hidden, err := exerciseModel.NewExercise("Somebody else's task", "", []string{"web"}, uuid.Nil, now)
	require.NoError(t, err)
	stored, err := exerciseRepo.New(db.Queries).Create(ctx, hidden)
	require.NoError(t, err)

	hosts := config.HostsConfig{Root: "example.test", API: "api.example.test", ID: "id.example.test", Admin: "admin.example.test", Exercises: "exercises.example.test", EventDomain: "example.test"}
	prot := protection.New(protection.Dependencies{UseCase: plainSession{id: person}, Config: config.AuthConfig{SessionEncryptionKey: "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f", Hosts: hosts},
		Rights: rightsRepo.New(db.Queries), Factors: rights.FactorsOff})
	router := gin.New()
	router.ContextWithFallback = true
	router.Use(gin.CustomRecoveryWithWriter(io.Discard, func(c *gin.Context, _ any) { c.AbortWithStatus(http.StatusTeapot) }), response.WithErrorHandler)
	uc := exercise.NewExerciseUseCase(exercise.Dependencies{Repo: db.Queries, Rights: rights.NewChecker(rightsRepo.New(db.Queries), rights.FactorsOff, nil)})
	exerciseHandler.NewExerciseAPIHandler(catalogUC{ExerciseUseCase: uc}, prot).Init(router.Group("api"))
	get := func(path string) (int, string) {
		req := httptest.NewRequest(http.MethodGet, path, nil)
		req.Host = hosts.API
		req.AddCookie(&http.Cookie{Name: authModel.SessionCookie, Value: "session"})
		w := httptest.NewRecorder()
		router.ServeHTTP(w, req)
		return w.Code, w.Body.String()
	}

	for path, want := range map[string]string{
		"/api/exercises?page=1&pageSize=20":          `"Total":0`,
		"/api/exercises":                             `"Items":[]`,
		"/api/exercises/tags":                        `"Data":[]`,
		"/api/exercises/authors":                     `"Data":[]`,
		"/api/exercises/access":                      `"Events":[]`,
		"/api/exercises/preferences/catalog-columns": `"Status"`,
	} {
		code, body := get(path)
		require.Equal(t, http.StatusOK, code, "%s: %s", path, body)
		require.Contains(t, body, want, path)
		require.NotContains(t, body, "Somebody else", path)
	}
	code, body := get("/api/exercises/" + stored.ID.String())
	require.Equal(t, http.StatusForbidden, code, body)
}
