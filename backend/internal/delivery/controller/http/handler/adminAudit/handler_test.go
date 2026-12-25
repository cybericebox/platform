package adminAudit_test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/authz"
	adminAuditHandler "github.com/cybericebox/platform/backend/internal/delivery/controller/http/handler/adminAudit"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	adminAuditUseCase "github.com/cybericebox/platform/backend/internal/useCase/adminAudit"
)

type fakeUC struct {
	got  adminAuditUseCase.Filter
	page adminAuditUseCase.Page
	err  error
	// targets are the objects of the rows of page, in order.
	targets [][]adminAuditUseCase.Target
	facet   string
}

func (f *fakeUC) FacetAdminActions(_ context.Context, field string, filter adminAuditUseCase.Filter) (map[string]int64, error) {
	f.facet, f.got = field, filter
	return map[string]int64{"/x": 2}, f.err
}

func (f *fakeUC) TargetsOf(_ context.Context, rows []postgres.AdminAuditLog) ([][]adminAuditUseCase.Target, error) {
	out := make([][]adminAuditUseCase.Target, len(rows))
	copy(out, f.targets)
	return out, f.err
}

func (f *fakeUC) ListAdminActions(_ context.Context, filter adminAuditUseCase.Filter) (adminAuditUseCase.Page, error) {
	f.got = filter
	return f.page, f.err
}

func (f *fakeUC) CountAdminActions(context.Context, adminAuditUseCase.Filter) (int64, error) {
	return 42, f.err
}

func (f *fakeUC) ExportAdminActions(
	_ context.Context,
	filter adminAuditUseCase.Filter,
	emit func(postgres.AdminAuditLog, []adminAuditUseCase.Target) error,
) (bool, error) {
	f.got = filter
	targets, _ := f.TargetsOf(context.Background(), f.page.Items)
	for i, row := range f.page.Items {
		if err := emit(row, targets[i]); err != nil {
			return false, err
		}
	}
	return false, f.err
}

type openProt struct{}

func (openProt) RequirePermission(rbac.Permission) gin.HandlerFunc { return func(c *gin.Context) {} }

func serve(uc *fakeUC, query string) *httptest.ResponseRecorder {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	r.Use(response.WithErrorHandler)
	adminAuditHandler.New(uc, openProt{}).Init(r.Group("api"))
	w := httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/admin/audit-log"+query, nil))
	return w
}

func TestAuditLogParsesEveryFilter(t *testing.T) {
	uc := &fakeUC{}
	actor := uuid.Must(uuid.NewV7())
	w := serve(uc, "?actorID="+actor.String()+"&permission=users.delete&route=/users&method=delete&status=4xx&from=2026-10-01T00:00:00Z&to=2026-10-02T00:00:00%2B03:00&targetKind=event&targetID=abc&targetName=Spring&cursor=c&limit=25")
	if w.Code != http.StatusOK {
		t.Fatalf("status %d: %s", w.Code, w.Body.String())
	}
	f := uc.got
	want := adminAuditUseCase.Filter{
		ActorIDs: []uuid.UUID{actor}, Permissions: []string{"users.delete"}, Routes: []string{"/users"},
		Methods: []string{"DELETE"}, StatusClasses: []int32{4}, TargetKinds: []string{"event"},
		TargetIDs: []string{"abc"}, TargetName: "Spring", Cursor: "c", Limit: 25, From: f.From, To: f.To,
	}
	if !reflect.DeepEqual(f, want) {
		t.Fatalf("filter = %+v", f)
	}
	if f.From == nil || f.To == nil || !f.From.Equal(time.Date(2026, 10, 1, 0, 0, 0, 0, time.UTC)) {
		t.Fatalf("from/to = %v %v", f.From, f.To)
	}
}

func TestAuditLogExactStatusAndClasses(t *testing.T) {
	uc := &fakeUC{}
	w := serve(uc, "?status=409&status=2XX&status=5xx&status=")
	if w.Code != http.StatusOK || !slices.Equal(uc.got.Statuses, []int32{409}) || !slices.Equal(uc.got.StatusClasses, []int32{2, 5}) {
		t.Errorf("%d %+v", w.Code, uc.got)
	}
}

func TestAuditLogFiltersTakeSeveralValues(t *testing.T) {
	uc := &fakeUC{}
	a, b := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	w := serve(uc, "?actorID="+a.String()+"&actorID="+b.String()+"&permission=a&permission=b&route=/x&route=/y&method=post&method=PUT&targetKind=team&targetKind=user&targetID=1&targetID=2")
	f := uc.got
	if w.Code != http.StatusOK || !slices.Equal(f.ActorIDs, []uuid.UUID{a, b}) || !slices.Equal(f.Permissions, []string{"a", "b"}) ||
		!slices.Equal(f.Routes, []string{"/x", "/y"}) || !slices.Equal(f.Methods, []string{"POST", "PUT"}) ||
		!slices.Equal(f.TargetKinds, []string{"team", "user"}) || !slices.Equal(f.TargetIDs, []string{"1", "2"}) {
		t.Errorf("%d %+v", w.Code, f)
	}
}

func TestAuditLogFacets(t *testing.T) {
	uc := &fakeUC{}
	for query, want := range map[string]int{"?field=route&method=post": http.StatusOK, "?field=actorID": http.StatusBadRequest} {
		gin.SetMode(gin.TestMode)
		r := gin.New()
		r.Use(response.WithErrorHandler)
		adminAuditHandler.New(uc, openProt{}).Init(r.Group("api"))
		w := httptest.NewRecorder()
		r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/admin/audit-log/facets"+query, nil))
		if w.Code != want || (want == http.StatusOK && !strings.Contains(w.Body.String(), `"Counts":{"/x":2}`)) {
			t.Errorf("%s: %d %s", query, w.Code, w.Body.String())
		}
	}
	if uc.facet != "route" || !slices.Equal(uc.got.Methods, []string{"POST"}) {
		t.Errorf("facet %q of %+v", uc.facet, uc.got)
	}
}

func TestAuditLogRefusesBadInput(t *testing.T) {
	for _, query := range []string{
		"?actorID=nope", "?status=abc", "?status=99", "?status=7xx", "?method=DROP%20TABLE", "?from=yesterday", "?to=2026-13-01",
		"?targetKind=id", "?permission=%27", "?route=users", "?" + strings.Repeat("method=GET&", 101), "?limit=0", "?limit=201", "?limit=x", "?from=2026-10-02T00:00:00Z&to=2026-10-01T00:00:00Z",
	} {
		if w := serve(&fakeUC{}, query); w.Code != http.StatusBadRequest {
			t.Errorf("%s: %d, want 400", query, w.Code)
		}
	}
	if w := serve(&fakeUC{err: adminAuditUseCase.ErrInvalidCursor}, "?cursor=garbage"); w.Code != http.StatusBadRequest {
		t.Errorf("a bad cursor is a client error: %d", w.Code)
	}
}

func TestAuditLogResponseShape(t *testing.T) {
	id := uuid.Must(uuid.NewV7())
	uc := &fakeUC{page: adminAuditUseCase.Page{
		Items:      []postgres.AdminAuditLog{{ID: id, Permission: "users.delete", Method: "DELETE", Route: "/users/:userID", ResponseStatus: 409, Target: "userID:x"}},
		NextCursor: "next",
	}}
	w := serve(uc, "")
	var env struct {
		Data struct {
			Items      []map[string]any
			NextCursor string
		}
	}
	if err := json.Unmarshal(w.Body.Bytes(), &env); err != nil || len(env.Data.Items) != 1 || env.Data.NextCursor != "next" {
		t.Fatalf("body %s (%v)", w.Body.String(), err)
	}
	for _, key := range []string{"ID", "ActorID", "Permission", "Method", "Route", "ResponseStatus", "CreatedAt", "Target"} {
		if _, ok := env.Data.Items[0][key]; !ok {
			t.Errorf("item lacks %s", key)
		}
	}
	if w := serve(&fakeUC{}, ""); !json.Valid(w.Body.Bytes()) || !strings.Contains(w.Body.String(), `"Items":[]`) {
		t.Errorf("an empty journal is an empty list, not null: %s", w.Body.String())
	}
}

func TestAuditLogCarriesTheChangesAndTheTotalOnTheFirstPage(t *testing.T) {
	changes := `[{"Field":"Role","Before":"user","After":"admin"},{"Field":"Password","Redacted":true}]`
	uc := &fakeUC{page: adminAuditUseCase.Page{
		Items: []postgres.AdminAuditLog{
			{
				ID:             uuid.Must(uuid.NewV7()),
				Method:         "PATCH",
				Route:          "/users/:userID/role",
				ResponseStatus: 200,
				Changes:        []byte(changes),
			},
		},
	}}
	var env struct {
		Data struct {
			Total *int64 `json:"Total"`
			Items []struct {
				Changes []adminAuditUseCase.Change `json:"Changes"`
			} `json:"Items"`
		} `json:"Data"`
	}
	if err := json.Unmarshal(serve(uc, "").Body.Bytes(), &env); err != nil {
		t.Fatal(err)
	}
	if env.Data.Total == nil || *env.Data.Total != 42 {
		t.Fatalf("the first page carries the found count: %+v", env.Data.Total)
	}
	got := env.Data.Items[0].Changes
	if len(got) != 2 || got[0].After != "admin" || !got[1].Redacted || got[1].After != nil {
		t.Fatalf("changes = %+v", got)
	}
	if err := json.Unmarshal(serve(uc, "?cursor=c").Body.Bytes(), &env); err != nil {
		t.Fatal(err)
	}
	if env.Data.Total != nil {
		t.Fatal("a later page does not repeat the count")
	}
	if body := serve(
		&fakeUC{
			page: adminAuditUseCase.Page{
				Items: []postgres.AdminAuditLog{{ID: uuid.Must(uuid.NewV7())}},
			},
		},
		"",
	).Body.String(); !strings.Contains(
		body,
		`"Changes":[]`,
	) {
		t.Errorf("an entry without changes has an empty list, not null: %s", body)
	}
}

func TestAuditLogExportIsCSVWithChangesAndNeutralizedFormulas(t *testing.T) {
	uc := &fakeUC{page: adminAuditUseCase.Page{Items: []postgres.AdminAuditLog{
		{
			ID: uuid.Must(
				uuid.NewV7(),
			),
			Method:         "PUT",
			Route:          "/settings/:key",
			ResponseStatus: 200,
			Target:         "=HYPERLINK(1)",
			Changes: []byte(
				`[{"Field":"Days","Before":30,"After":60},{"Field":"SmtpPassword","Redacted":true}]`,
			),
		},
	}}}
	gin.SetMode(gin.TestMode)
	r := gin.New()
	r.Use(response.WithErrorHandler)
	adminAuditHandler.New(uc, openProt{}).Init(r.Group("api"))
	w := httptest.NewRecorder()
	r.ServeHTTP(
		w,
		httptest.NewRequest(
			http.MethodGet,
			"/api/admin/audit-log/export?status=2xx&cursor=ignored&limit=5",
			nil,
		),
	)
	if w.Code != http.StatusOK || !strings.HasPrefix(w.Header().Get("Content-Type"), "text/csv") {
		t.Fatalf("export: %d %s", w.Code, w.Header().Get("Content-Type"))
	}
	body := w.Body.String()
	if !strings.Contains(body, "Days: 30 -> 60") ||
		!strings.Contains(body, "SmtpPassword: changed (hidden)") {
		t.Fatalf("changes missing: %s", body)
	}
	if strings.Contains(body, ",=HYPERLINK") {
		t.Fatalf("a formula in a cell must be neutralized: %s", body)
	}
	if !slices.Equal(uc.got.StatusClasses, []int32{2}) {
		t.Fatalf("the export honours the filters: %+v", uc.got)
	}
	if w2 := httptest.NewRecorder(); true {
		r.ServeHTTP(
			w2,
			httptest.NewRequest(http.MethodGet, "/api/admin/audit-log/export?status=bogus", nil),
		)
		if w2.Code != http.StatusBadRequest {
			t.Fatalf("a bad filter is refused: %d", w2.Code)
		}
	}
}

func TestAuditLogMineFilterUsesTheCaller(t *testing.T) {
	me := uuid.Must(uuid.NewV7())
	other := uuid.Must(uuid.NewV7())
	uc := &fakeUC{}
	gin.SetMode(gin.TestMode)
	r := gin.New()
	r.Use(response.WithErrorHandler, func(c *gin.Context) {
		c.Request = c.Request.WithContext(rbac.ContextWithCurrentUserSession(c.Request.Context(), rbac.Claims{UserID: me}))
	})
	adminAuditHandler.New(uc, openProt{}).Init(r.Group("api"))
	w := httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/admin/audit-log?mine=true&actorID="+other.String(), nil))
	if w.Code != http.StatusOK || !slices.Equal(uc.got.ActorIDs, []uuid.UUID{me}) {
		t.Fatalf("mine must win over actorID: %d %+v", w.Code, uc.got.ActorIDs)
	}
	w = httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/admin/audit-log?mine=false&actorID="+other.String(), nil))
	if !slices.Equal(uc.got.ActorIDs, []uuid.UUID{other}) {
		t.Fatalf("without mine the actorID filter stays: %+v", uc.got.ActorIDs)
	}
}

// Route mirrors protection.Route: the declaration decides nothing, the legacy gate runs unchanged.
func (openProt) Route(_ authz.Decl, legacy gin.HandlerFunc) gin.HandlerFunc {
	return func(c *gin.Context) {
		if legacy != nil {
			legacy(c)
		}
	}
}

func TestAuditLogNamesTheTargetsInTheListAndTheExport(t *testing.T) {
	uc := &fakeUC{
		page: adminAuditUseCase.Page{Items: []postgres.AdminAuditLog{{ID: uuid.Must(uuid.NewV7()), Target: "team:t1"}}},
		targets: [][]adminAuditUseCase.Target{{
			{Kind: "team", ID: "t1", Name: "Red Foxes", Exists: true},
		}},
	}
	w := serve(uc, "")
	want := `"Targets":[{"Kind":"team","ID":"t1","Name":"Red Foxes","Exists":true}]`
	if w.Code != http.StatusOK || !strings.Contains(w.Body.String(), want) {
		t.Fatalf("list: %d %s", w.Code, w.Body.String())
	}

	gin.SetMode(gin.TestMode)
	r := gin.New()
	adminAuditHandler.New(uc, openProt{}).Init(r.Group("api"))
	out := httptest.NewRecorder()
	r.ServeHTTP(out, httptest.NewRequest(http.MethodGet, "/api/admin/audit-log/export", nil))
	if !strings.Contains(out.Body.String(), "team: Red Foxes") {
		t.Fatalf("export: %s", out.Body.String())
	}
}

// The values to choose from come from the code: no call reaches the journal.
func TestAuditLogFilterValues(t *testing.T) {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	r.Use(response.WithErrorHandler)
	adminAuditHandler.New(nil, openProt{}).Init(r.Group("api"))
	w := httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/admin/audit-log/facets", nil))
	for _, want := range []string{
		`"mail.edit"`, `{"Method":"PUT","Route":"/api/mail/settings/footer"}`, `"TargetKinds":["agent",`,
	} {
		if w.Code != http.StatusOK || !strings.Contains(w.Body.String(), want) {
			t.Fatalf("no %s in %d %.300s", want, w.Code, w.Body.String())
		}
	}
	if strings.Contains(w.Body.String(), "footer/preview") {
		t.Fatal("a reading POST is offered")
	}
}
