package handler

import (
	"context"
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
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/routerights"
	authModel "github.com/cybericebox/platform/backend/internal/model/auth"
	secondFactorModel "github.com/cybericebox/platform/backend/internal/model/secondFactor"
	adminAuditUseCase "github.com/cybericebox/platform/backend/internal/useCase/adminAudit"
	authUseCase "github.com/cybericebox/platform/backend/internal/useCase/auth"
)

// signedIn is the auth port of a caller with a live session and nothing else.
type signedIn struct{}

func (signedIn) OpenSession(string) (authUseCase.SessionPass, error) {
	pass := authUseCase.SessionPass{}
	pass.Ticket.UserID = matrixUser
	return pass, nil
}
func (signedIn) LoadCaller(context.Context, authUseCase.SessionPass) (authModel.AuthClaims, error) {
	return authModel.AuthClaims{UserID: matrixUser, SessionID: matrixUser, Role: "user"}, nil
}
func (signedIn) SessionAlive(authUseCase.SessionPass) bool                        { return true }
func (signedIn) ReissueCookie(authUseCase.SessionPass) (string, bool)             { return "", false }
func (signedIn) SignOut(context.Context, uuid.UUID) error                         { return nil }
func (signedIn) RecordAdminAction(context.Context, adminAuditUseCase.Entry) error { return nil }
func (signedIn) StepUpState(context.Context, uuid.UUID) (secondFactorModel.StepUp, error) {
	return secondFactorModel.StepUp{}, nil
}

type rightsStore struct {
	grantsStore
	matrixObjects
}

// Every listed route on the real router and the real gates, for every ready role given on everything, on its own event
// or module and on a foreign one: the router refuses (403) exactly when the rights do not open the route, and a route of
// one event or one module is closed to the role of another. A request that is let in stops at the missing use case.
func TestEveryReadyRoleOnTheRealRouter(t *testing.T) {
	gin.SetMode(gin.TestMode)
	hosts := config.HostsConfig{Root: "example.test", API: "api.example.test", ID: "id.example.test", Admin: "admin.example.test", Exercises: "exercises.example.test", EventDomain: "example.test"}
	auth := config.AuthConfig{SessionEncryptionKey: "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f", Hosts: hosts}

	routes := listedRoutes(t)
	store := &rightsStore{}
	prot := protection.New(protection.Dependencies{UseCase: signedIn{}, Config: auth, Rights: store, Factors: rights.FactorsOff})
	router := gin.New()
	router.Use(gin.CustomRecoveryWithWriter(io.Discard, func(c *gin.Context, _ any) { c.AbortWithStatus(http.StatusTeapot) }), response.WithErrorHandler)
	NewAPIHandler(nil, prot, auth).Init(router)

	status := func(s routeSummary, on target) int {
		segments := strings.Split(s.path, "/")
		for i, segment := range segments {
			switch {
			case !strings.HasPrefix(segment, ":"):
			case segment == ":id" && (s.decl.Scope.Kind() == "event" || s.decl.Scope.Kind() == "own-team"):
				segments[i] = on.event.String()
			case segment == ":id":
				segments[i] = on.module.String()
			case segment == ":fileID":
				segments[i] = matrixFile.String()
			default:
				segments[i] = matrixOtherEvent.String()
			}
		}
		req := httptest.NewRequest(s.method, strings.Join(segments, "/"), strings.NewReader("{}"))
		req.Host = hosts.API
		req.AddCookie(&http.Cookie{Name: authModel.SessionCookie, Value: "session"})
		w := httptest.NewRecorder()
		router.ServeHTTP(w, req)
		return w.Code
	}

	here, foreign := target{matrixEvent, matrixModule}, target{matrixOtherEvent, matrixOtherModule}
	for _, r := range rights.ReadyRoles() {
		g := grantOf(r)
		var grants rights.Grants
		switch r.Kind {
		case rights.KindPlatform:
			grants = onAll(g)
		case rights.KindEvent:
			grants = rights.Grants{Events: map[uuid.UUID][]rights.Grant{matrixEvent: {g}}}
		case rights.KindModule:
			grants = rights.Grants{Modules: map[uuid.UUID][]rights.Grant{matrixModule: {g}}}
		}
		store.grants = grants
		for _, s := range routes {
			kind := s.decl.Scope.Kind()
			targets := []target{here}
			if r.Kind != rights.KindPlatform && (kind == "event" || kind == "object" && strings.Contains(s.path, "/:id")) {
				targets = append(targets, foreign)
			}
			for _, on := range targets {
				open := admit(t, s, grants, matrixWithFactor, on) == routerights.Admitted
				if on == foreign && open {
					t.Errorf("%s %s: %s opens a foreign object", s.method, s.path, r.Key)
				}
				code := status(s, on)
				switch refused := code == http.StatusForbidden; {
				// A route with a relation passes to its use case, which checks the relation.
				case refused && (open || s.decl.Relation != ""):
					t.Errorf("%s %s: %s is refused", s.method, s.path, r.Key)
				case !refused && !open && s.decl.Relation == "":
					t.Errorf("%s %s: %s is let in (%d)", s.method, s.path, r.Key, code)
				}
			}
		}
	}

	// Nobody without a grant passes a listed route.
	store.grants = rights.Grants{}
	for _, s := range routes {
		if s.decl.Relation != "" {
			continue
		}
		if code := status(s, here); code != http.StatusForbidden {
			t.Errorf("%s %s: opens without any right (%d)", s.method, s.path, code)
		}
	}
}

func (signedIn) SnapshotTargets(context.Context, string, string) []adminAuditUseCase.StoredTarget {
	return nil
}
