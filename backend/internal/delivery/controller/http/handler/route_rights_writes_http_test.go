package handler

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/config"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/protection"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	authModel "github.com/cybericebox/platform/backend/internal/model/auth"
)

// A right of another kind, or one that only looks, does not open a write of an event on the real router.
func TestWritesOfAnEventRefuseOtherRights(t *testing.T) {
	gin.SetMode(gin.TestMode)
	hosts := config.HostsConfig{Root: "example.test", API: "api.example.test", ID: "id.example.test", Admin: "admin.example.test", Exercises: "exercises.example.test", EventDomain: "example.test"}
	auth := config.AuthConfig{SessionEncryptionKey: "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f", Hosts: hosts}
	store := &rightsStore{}
	prot := protection.New(protection.Dependencies{UseCase: signedIn{}, Config: auth, Rights: store, Factors: rights.FactorsOff})
	router := gin.New()
	router.Use(gin.CustomRecoveryWithWriter(io.Discard, func(c *gin.Context, _ any) { c.AbortWithStatus(http.StatusTeapot) }), response.WithErrorHandler)
	NewAPIHandler(nil, prot, auth).Init(router)

	status := func(method, path string) int {
		req := httptest.NewRequest(method, path, strings.NewReader("{}"))
		req.Host = hosts.API
		req.AddCookie(&http.Cookie{Name: authModel.SessionCookie, Value: "session"})
		w := httptest.NewRecorder()
		router.ServeHTTP(w, req)
		return w.Code
	}
	onAllRights := func(rs ...rights.Right) rights.Grants {
		return rights.Grants{All: []rights.Grant{{Rights: rs}}}
	}
	onEvent := func(rs ...rights.Right) rights.Grants {
		return rights.Grants{Events: map[uuid.UUID][]rights.Grant{matrixEvent: {{Rights: rs}}}}
	}
	manage := "/api/events/" + matrixEvent.String() + "/manage/"
	for name, tc := range map[string]struct {
		grants       rights.Grants
		method, path string
	}{
		"copying modules everywhere is no role at the event": {
			onAllRights(rights.ModuleList, rights.ModuleOpenFull, rights.ModuleCreate, rights.ModuleCopy),
			http.MethodPost, manage + "exercises/" + matrixModule.String() + "/fork",
		},
		"the preview alone does not save its list": {
			onEvent(rights.EventSee, rights.EventOpen, rights.EventTasksView, rights.EventPreview),
			http.MethodPut, manage + "participant-preview/settings",
		},
		"reading form answers does not upload an answer": {
			onEvent(rights.EventSee, rights.EventOpen, rights.EventFormsView, rights.EventFormsAnswers),
			http.MethodPost, manage + "answer-files",
		},
	} {
		store.grants = tc.grants
		if code := status(tc.method, tc.path); code != http.StatusForbidden {
			t.Errorf("%s: %s %s answers %d, want 403", name, tc.method, tc.path, code)
		}
	}
}

// The mark of a right that needs a second factor also asks a fresh confirmation of the change it opens; reading and a
// change that takes no such right ask none.
func TestChangesWithDangerousRightsAskForAConfirmation(t *testing.T) {
	gin.SetMode(gin.TestMode)
	hosts := config.HostsConfig{Root: "example.test", API: "api.example.test", ID: "id.example.test", Admin: "admin.example.test", Exercises: "exercises.example.test", EventDomain: "example.test"}
	auth := config.AuthConfig{SessionEncryptionKey: "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f", Hosts: hosts, Authz: config.AuthzConfig{StepUpRequired: true}}
	store := &rightsStore{}
	store.grants = rights.Grants{All: []rights.Grant{{Full: true}}}
	prot := protection.New(protection.Dependencies{UseCase: signedIn{}, Config: auth, Rights: store, Factors: rights.FactorsOff})
	router := gin.New()
	router.Use(gin.CustomRecoveryWithWriter(io.Discard, func(c *gin.Context, _ any) { c.AbortWithStatus(http.StatusTeapot) }), response.WithErrorHandler)
	NewAPIHandler(nil, prot, auth).Init(router)

	for _, tc := range []struct {
		method, path string
		asked        bool
	}{
		{http.MethodDelete, "/api/users/" + matrixOtherEvent.String(), true},
		{http.MethodDelete, "/api/events/" + matrixEvent.String(), true},
		{http.MethodGet, "/api/users", false},
		{http.MethodPut, "/api/events/" + matrixEvent.String() + "/manage/hints", false},
	} {
		req := httptest.NewRequest(tc.method, tc.path, strings.NewReader("{}"))
		req.Host = hosts.API
		req.AddCookie(&http.Cookie{Name: authModel.SessionCookie, Value: "session"})
		w := httptest.NewRecorder()
		router.ServeHTTP(w, req)
		if asked := w.Code == http.StatusUnauthorized; asked != tc.asked {
			t.Errorf("%s %s answers %d, confirmation asked=%v, want %v", tc.method, tc.path, w.Code, asked, tc.asked)
		}
	}
}
