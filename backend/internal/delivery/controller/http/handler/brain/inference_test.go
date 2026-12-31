package brain_test

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/authz"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/audit"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/handler/brain"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	assistantUseCase "github.com/cybericebox/platform/backend/internal/useCase/assistant"
)

type inferenceUC struct {
	brain.IUseCase
	got  assistantUseCase.InferenceInput
	role assistantUseCase.RoleInput
}

func (u *inferenceUC) SetInferenceRole(_ context.Context, _ string, in assistantUseCase.RoleInput, _ string) (assistantUseCase.InferenceView, error) {
	u.role = in
	return assistantUseCase.InferenceView{Supported: true}, nil
}

func (u *inferenceUC) SetInference(_ context.Context, in assistantUseCase.InferenceInput, _ string) (assistantUseCase.InferenceView, error) {
	u.got = in
	return assistantUseCase.InferenceView{Supported: true, KeySet: true}, nil
}

type openProt struct{ changes *[]string }

func (openProt) RequirePermission(rbac.Permission) gin.HandlerFunc { return func(*gin.Context) {} }

func (p openProt) Route(authz.Decl, gin.HandlerFunc) gin.HandlerFunc {
	return func(ctx *gin.Context) {
		ctx.Next()
		raw, _ := json.Marshal(audit.Changes(ctx))
		*p.changes = append(*p.changes, string(raw))
	}
}

// The key of one role goes through the same way.
func TestInferenceKeyOfARoleIsNeverRepeated(t *testing.T) {
	gin.SetMode(gin.TestMode)
	const secret = "sk-very-secret-role"
	uc := &inferenceUC{}
	var journal []string
	router := gin.New()
	router.Use(response.WithErrorHandler)
	brain.New(uc, openProt{changes: &journal}).Init(router.Group("api"))
	send := func(body string) *httptest.ResponseRecorder {
		w := httptest.NewRecorder()
		router.ServeHTTP(w, httptest.NewRequest(http.MethodPut, "/api/brain/inference/roles/first", strings.NewReader(body)))
		return w
	}

	ok := send(`{"AccessKey":"` + secret + `","Model":"small","Revision":"1"}`)
	require.Equal(t, http.StatusOK, ok.Code)
	require.Equal(t, secret, string(*uc.role.AccessKey))
	require.NotContains(t, ok.Body.String(), secret)
	require.Equal(t, `[{"Field":"Role.first","Redacted":true},{"Field":"AccessKey","Redacted":true},{"Field":"Model","Redacted":true}]`, journal[0])
	require.NotContains(t, send(`{"AccessKey":"`+secret+`",`).Body.String(), secret)
}

// The access key goes through: no answer, no journal entry and no parse error repeats it.
func TestInferenceKeyIsNeverRepeated(t *testing.T) {
	gin.SetMode(gin.TestMode)
	const secret = "sk-very-secret-value"
	uc := &inferenceUC{}
	var journal []string
	router := gin.New()
	router.Use(response.WithErrorHandler)
	brain.New(uc, openProt{changes: &journal}).Init(router.Group("api"))
	send := func(body string) *httptest.ResponseRecorder {
		w := httptest.NewRecorder()
		router.ServeHTTP(w, httptest.NewRequest(http.MethodPut, "/api/brain/inference", strings.NewReader(body)))
		return w
	}

	ok := send(`{"AccessKey":"` + secret + `","Model":"big","Revision":"1"}`)
	require.Equal(t, http.StatusOK, ok.Code)
	require.Equal(t, secret, string(*uc.got.AccessKey))
	require.NotContains(t, ok.Body.String(), secret)
	require.Equal(t, `[{"Field":"AccessKey","Redacted":true},{"Field":"Model","Redacted":true}]`, journal[0])

	for _, body := range []string{`{"AccessKey":"` + secret + `",`, `{"Model":5,"AccessKey":"` + secret + `"}`} {
		bad := send(body)
		require.Equal(t, http.StatusBadRequest, bad.Code)
		require.False(t, bytes.Contains(bad.Body.Bytes(), []byte(secret)))
	}
}
