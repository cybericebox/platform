package accessGroup_test

import (
	"bytes"
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/authz"
	accessGroupHandler "github.com/cybericebox/platform/backend/internal/delivery/controller/http/handler/accessGroup"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	accessGroupModel "github.com/cybericebox/platform/backend/internal/model/accessGroup"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	accessGroupUseCase "github.com/cybericebox/platform/backend/internal/useCase/accessGroup"
)

type fakeUC struct {
	calls []string
	err   error
}

func (f *fakeUC) note(s string) { f.calls = append(f.calls, s) }
func (f *fakeUC) ListGroups(_ context.Context, filter accessGroupUseCase.Filter) ([]accessGroupUseCase.Group, error) {
	if len(filter.MemberIDs) > 0 {
		ids := make([]string, len(filter.MemberIDs))
		for i, id := range filter.MemberIDs {
			ids[i] = id.String()
		}
		f.note("list of " + strings.Join(ids, ","))
		return nil, f.err
	}
	f.note("list")
	return nil, f.err
}
func (f *fakeUC) GetGroup(context.Context, uuid.UUID) (accessGroupUseCase.GroupView, error) {
	f.note("get")
	return accessGroupUseCase.GroupView{}, f.err
}
func (f *fakeUC) CreateGroup(_ context.Context, name, _ string) (accessGroupUseCase.Group, error) {
	f.note("create " + name)
	return accessGroupUseCase.Group{Name: name}, f.err
}
func (f *fakeUC) UpdateGroup(context.Context, uuid.UUID, string, string) (accessGroupUseCase.Group, error) {
	f.note("update")
	return accessGroupUseCase.Group{}, f.err
}
func (f *fakeUC) ArchiveGroup(context.Context, uuid.UUID) error { f.note("archive"); return f.err }
func (f *fakeUC) AddMember(context.Context, uuid.UUID, uuid.UUID) error {
	f.note("add")
	return f.err
}
func (f *fakeUC) RemoveMember(context.Context, uuid.UUID, uuid.UUID) error {
	f.note("remove")
	return f.err
}
func (f *fakeUC) ListGroupGrants(context.Context, uuid.UUID) ([]accessGroupUseCase.Grant, error) {
	f.note("grants")
	return nil, f.err
}

type openProt struct{}

func (openProt) RequirePermission(rbac.Permission) gin.HandlerFunc          { return func(*gin.Context) {} }
func (openProt) Route(_ authz.Decl, legacy gin.HandlerFunc) gin.HandlerFunc { return legacy }

func serve(uc *fakeUC, method, path, body string) *httptest.ResponseRecorder {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	r.Use(response.WithErrorHandler)
	accessGroupHandler.New(uc, openProt{}).Init(r.Group("api"))
	w := httptest.NewRecorder()
	req := httptest.NewRequest(method, "/api/access/groups"+path, bytes.NewBufferString(body))
	req.Header.Set("Content-Type", "application/json")
	r.ServeHTTP(w, req)
	return w
}

// Which change asks a confirmation is the matter of the gate (routerights); here each route reaches its use case.
func TestEveryRouteReachesItsUseCase(t *testing.T) {
	g, u := uuid.Must(uuid.NewV7()).String(), uuid.Must(uuid.NewV7()).String()
	for _, tc := range []struct {
		method, path, body string
		call               string
	}{
		{http.MethodGet, "", "", "list"},
		{http.MethodGet, "?member=" + u, "", "list of " + u},
		{http.MethodGet, "?member=" + u + "&member=" + g, "", "list of " + u + "," + g},
		{http.MethodGet, "/" + g, "", "get"},
		{http.MethodGet, "/" + g + "/grants", "", "grants"},
		{http.MethodPost, "", `{"Name":"Jury"}`, "create Jury"},
		{http.MethodPatch, "/" + g, `{"Name":"Jury"}`, "update"},
		{http.MethodDelete, "/" + g, "", "archive"},
		{http.MethodPut, "/" + g + "/members/" + u, "", "add"},
		{http.MethodDelete, "/" + g + "/members/" + u, "", "remove"},
	} {
		uc := &fakeUC{}
		w := serve(uc, tc.method, tc.path, tc.body)
		if w.Code != http.StatusOK {
			t.Errorf("%s %s: %d %s", tc.method, tc.path, w.Code, w.Body.String())
			continue
		}
		if len(uc.calls) != 1 || uc.calls[0] != tc.call {
			t.Errorf("%s %s: calls %v, want %q", tc.method, tc.path, uc.calls, tc.call)
		}
	}
}

func TestRefusesBadInput(t *testing.T) {
	g := uuid.Must(uuid.NewV7()).String()
	for _, tc := range []struct{ method, path, body string }{
		{http.MethodGet, "/nope", ""},
		{http.MethodPost, "", `{}`},
		{http.MethodPost, "", `not json`},
		{http.MethodPut, "/" + g + "/members/nope", ""},
	} {
		uc := &fakeUC{}
		if w := serve(uc, tc.method, tc.path, tc.body); w.Code != http.StatusBadRequest || len(uc.calls) != 0 {
			t.Errorf("%s %s %q: %d, calls %v, want 400 and no call", tc.method, tc.path, tc.body, w.Code, uc.calls)
		}
	}
}

func TestDomainErrorsKeepTheirStatus(t *testing.T) {
	g := uuid.Must(uuid.NewV7()).String()
	for _, tc := range []struct {
		err  error
		code int
	}{
		{accessGroupModel.ErrGroupNotFound.Err(), http.StatusNotFound},
		{accessGroupModel.ErrOwnGroup.Err(), http.StatusForbidden},
		{accessGroupModel.ErrParticipantConflict.Err(), http.StatusConflict},
	} {
		if w := serve(&fakeUC{err: tc.err}, http.MethodDelete, "/"+g, ""); w.Code != tc.code {
			t.Errorf("%v: %d, want %d", tc.err, w.Code, tc.code)
		}
	}
}
