package handler

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/config"
	accessHandler "github.com/cybericebox/platform/backend/internal/delivery/controller/http/handler/accessRole"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/protection"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/rightsRepo"
	authModel "github.com/cybericebox/platform/backend/internal/model/auth"
	accessUseCase "github.com/cybericebox/platform/backend/internal/useCase/access"
)

// accessCall sends one request to the routes of access to a module, through the real gates.
func (f *catalogEntry) accessCall(person uuid.UUID, method, path, payload string) (int, string) {
	f.t.Helper()
	hosts := config.HostsConfig{Root: "example.test", API: "api.example.test", ID: "id.example.test", Admin: "admin.example.test", Exercises: "exercises.example.test", EventDomain: "example.test"}
	auth := config.AuthConfig{SessionEncryptionKey: "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f", Hosts: hosts}
	store := rightsRepo.New(f.db.Queries)
	var factors rights.Factors = rights.FactorsOff
	if f.noFactor {
		factors = noFactors{}
	}
	prot := protection.New(protection.Dependencies{UseCase: personSession{id: person}, Config: auth, Rights: store, Factors: factors})
	router := gin.New()
	router.Use(gin.CustomRecoveryWithWriter(io.Discard, func(c *gin.Context, _ any) { c.AbortWithStatus(http.StatusTeapot) }), response.WithErrorHandler)
	uc := accessUseCase.New(f.db.Queries, postgres.NewUnitOfWorker[accessUseCase.Repository](postgres.NewUoWFactory(f.db.Pool)), factors, nil)
	accessHandler.New(accessUseCases{Roles: uc}, prot).Init(router.Group("api"))
	req := httptest.NewRequest(method, path, strings.NewReader(payload))
	req.Host = hosts.API
	req.AddCookie(&http.Cookie{Name: authModel.SessionCookie, Value: "session"})
	w := httptest.NewRecorder()
	router.ServeHTTP(w, req)
	return w.Code, w.Body.String()
}

// Who was given «May give access» tries every way past it through the API.
func TestMayGiveAccessOverTheAPI(t *testing.T) {
	f := newCatalogEntry(t)
	delegate, person := f.person("delegate@entry.test", "Delegate"), f.person("person@entry.test", "Person")
	grants := "/api/exercises/" + f.mine.String() + "/grants"
	body := func(subject uuid.UUID, role, more string) string {
		return `{"SubjectType":"user","SubjectID":"` + subject.String() + `","Role":"` + role + `"` + more + `}`
	}
	refused := func(by uuid.UUID, method, path, payload string) {
		t.Helper()
		code, answer := f.accessCall(by, method, path, payload)
		require.GreaterOrEqual(t, code, 400, "%s %s %s: %s", method, path, payload, answer)
		require.Less(t, code, 500, "%s %s %s: %s", method, path, payload, answer)
	}
	held := func(subject uuid.UUID) int {
		var n int
		require.NoError(t, f.db.Pool.QueryRow(t.Context(), `SELECT count(*) FROM module_access_grants WHERE exercise_id = $1 AND subject_id = $2`, f.mine, subject).Scan(&n))
		return n
	}

	code, answer := f.accessCall(f.author, http.MethodPost, grants, body(delegate, rights.RoleModuleEditor, `,"MayShare":true`))
	require.Equal(t, http.StatusOK, code, answer)
	code, answer = f.accessCall(delegate, http.MethodPost, grants, body(person, rights.RoleModuleUses, ""))
	require.Equal(t, http.StatusOK, code, answer)

	stranger := f.person("stranger@entry.test", "Stranger")
	// Raising somebody to what one may not give, and oneself.
	refused(delegate, http.MethodPost, grants, body(stranger, rights.RoleModuleEditor, `,"MayShare":true`))
	refused(delegate, http.MethodPost, grants, body(stranger, rights.RoleModuleExport, ""))
	refused(delegate, http.MethodPost, grants, body(stranger, rights.RoleModuleShare, ""))
	refused(delegate, http.MethodPost, grants, body(stranger, rights.RoleModuleOwner, ""))
	refused(delegate, http.MethodPost, grants, body(delegate, rights.RoleModuleEditor, `,"MayShare":true`))
	refused(delegate, http.MethodPost, grants, body(f.author, rights.RoleModuleUses, ""))
	refused(delegate, http.MethodPut, "/api/exercises/"+f.mine.String()+"/owner", `{"UserID":"`+delegate.String()+`"}`)
	require.Zero(t, held(stranger))
	// A module that is not theirs.
	refused(delegate, http.MethodPost, "/api/exercises/"+f.foreign.String()+"/grants", body(stranger, rights.RoleModuleUses, ""))
	refused(delegate, http.MethodGet, "/api/exercises/"+f.foreign.String()+"/grants", "")

	// Without a second factor the right sleeps; after their own editing ran out it is gone.
	f.noFactor = true
	refused(delegate, http.MethodPost, grants, body(stranger, rights.RoleModuleUses, ""))
	f.noFactor = false
	f.exec(`UPDATE module_access_grants SET expires_at = now() - interval '1 minute' WHERE exercise_id = $1 AND subject_id = $2`, f.mine, delegate)
	refused(delegate, http.MethodPost, grants, body(stranger, rights.RoleModuleUses, ""))
	refused(delegate, http.MethodGet, grants, "")
	require.Zero(t, held(stranger))
}
