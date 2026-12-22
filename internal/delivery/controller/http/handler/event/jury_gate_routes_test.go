package event_test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"regexp"
	"slices"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/backend/internal/authz"
	"github.com/cybericebox/backend/internal/delivery/controller/http/handler/event"
	"github.com/cybericebox/backend/internal/delivery/controller/http/response"
	eventManagerModel "github.com/cybericebox/backend/internal/model/eventManager"
	"github.com/cybericebox/backend/internal/model/rbac"
	eventUseCase "github.com/cybericebox/backend/internal/useCase/event"
)

// jurorUC is the event of a person who holds the jury role and is no organiser: today's gate (event_managers) refuses them
// everywhere, the jury role is the only thing that admits them.
type jurorUC struct {
	*fairPlayHTTPUC
	jury, holds bool
}

func (u jurorUC) RequireManageEvent(context.Context, uuid.UUID, uuid.UUID) error {
	return eventManagerModel.ErrEventManagementForbidden.Err()
}
func (u jurorUC) RequireManageEventFor(context.Context, uuid.UUID, uuid.UUID, authz.Key) error {
	return eventManagerModel.ErrEventManagementForbidden.Err()
}
func (u jurorUC) RequireReadEvent(context.Context, uuid.UUID, uuid.UUID) error {
	return eventManagerModel.ErrEventManagementForbidden.Err()
}
func (u jurorUC) VerdictHolder(context.Context, uuid.UUID) (bool, bool, error) {
	return u.jury, u.holds, nil
}
func (u jurorUC) EventKeys(context.Context, uuid.UUID, rbac.Claims) ([]authz.Key, error) {
	return nil, nil
}
func (u jurorUC) GetEvent(context.Context, uuid.UUID) (eventUseCase.EventView, error) {
	return eventUseCase.EventView{}, nil
}

// The routes the page of the jury uses, from the entry to the decision: the only routes of the panel a juror who is no
// organiser passes in the gate mode.
var juryRoutes = map[string]bool{
	"GET /api/events/:id/manage/access":                             true,
	"GET /api/events/:id/manage/fairplay/cases":                     true,
	"GET /api/events/:id/manage/fairplay/cases/:caseId":             true,
	"GET /api/events/:id/manage/fairplay/timeline":                  true,
	"GET /api/events/:id/manage/fairplay/tasks":                     true,
	"GET /api/events/:id/manage/fairplay/reports":                   true,
	"GET /api/events/:id/manage/fairplay/reports/:reportId":         true,
	"POST /api/events/:id/manage/fairplay/cases/:caseId/decision":   true,
	"POST /api/events/:id/manage/fairplay/cases/:caseId/revision":   true,
	"POST /api/events/:id/manage/fairplay/reports/:reportId/answer": true,
	// Annulling an answer is a decision of the jury by the same key (spec §4.2); it is the one route beside the page.
	"POST /api/events/:id/manage/solution-attempts/annul":         true,
	"POST /api/events/:id/manage/fairplay/reports/:reportId/case": true,
}

var param = regexp.MustCompile(`:[A-Za-z]+`)

func jurorRouter(uc event.IUseCase, actor uuid.UUID) *gin.Engine {
	gin.SetMode(gin.TestMode)
	router := gin.New()
	router.Use(response.WithErrorHandler)
	router.Use(func(ctx *gin.Context) {
		ctx.Request = ctx.Request.WithContext(rbac.ContextWithCurrentUserSession(ctx.Request.Context(), rbac.Claims{UserID: actor, Role: rbac.RoleUser}))
		ctx.Next()
	})
	event.NewEventAPIHandler(uc, allowEventCRUD{}).Init(router.Group("api"))
	return router
}

func callRoute(router *gin.Engine, method, template string, eventID uuid.UUID) (code int, panicked bool) {
	path := strings.Replace(template, ":id", eventID.String(), 1)
	path = param.ReplaceAllStringFunc(path, func(string) string { return uuid.Must(uuid.NewV7()).String() })
	defer func() {
		if recover() != nil {
			panicked = true
		}
	}()
	w := httptest.NewRecorder()
	body := strings.NewReader("{}")
	req := httptest.NewRequest(method, path, body)
	req.Header.Set("Content-Type", "application/json")
	router.ServeHTTP(w, req)
	return w.Code, false
}

// A juror who is no organiser gets the page of the jury and nothing else of the panel: every other route of /manage refuses
// them, and the routes of the page pass (both sides, in the gate mode).
func TestJurorWhoIsNoOrganiserGetsThePageOfTheJuryAndNothingElse(t *testing.T) {
	actor, eventID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	router := jurorRouter(jurorUC{fairPlayHTTPUC: &fairPlayHTTPUC{}, jury: true, holds: true}, actor)
	seen := 0
	for _, route := range router.Routes() {
		if !strings.HasPrefix(route.Path, "/api/events/:id/manage/") {
			continue
		}
		id := route.Method + " " + route.Path
		seen++
		code, panicked := callRoute(router, route.Method, route.Path, eventID)
		if juryRoutes[id] {
			if code == http.StatusForbidden || panicked {
				t.Errorf("%s: the page of the jury is refused to a juror (status %d, panic %v)", id, code, panicked)
			}
			continue
		}
		if code != http.StatusForbidden {
			t.Errorf("%s: a juror who is no organiser reaches the panel beyond the page of the jury (status %d, panic %v)", id, code, panicked)
		}
	}
	if seen < 100 {
		t.Fatalf("only %d manage routes seen", seen)
	}
	for id := range juryRoutes {
		found := false
		for _, route := range router.Routes() {
			found = found || route.Method+" "+route.Path == id
		}
		if !found {
			t.Errorf("%s is listed as a route of the jury and is not mounted", id)
		}
	}
}

// Somebody who holds no jury role gets nothing from it: today's gate decides, and the page of the jury is closed too.
func TestAStrangerGetsNothingOfThePageOfTheJury(t *testing.T) {
	actor, eventID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	for _, uc := range []jurorUC{{fairPlayHTTPUC: &fairPlayHTTPUC{}}, {fairPlayHTTPUC: &fairPlayHTTPUC{}, jury: true}} {
		router := jurorRouter(uc, actor)
		for id := range juryRoutes {
			parts := strings.SplitN(id, " ", 2)
			if code, _ := callRoute(router, parts[0], parts[1], eventID); code != http.StatusForbidden {
				t.Errorf("%s: status %d for a person who holds no jury role", id, code)
			}
		}
	}
}

// The entry answers the keys of the page of the jury only; an organiser who is no juror does not get the decision key
// while the event has a jury.
func TestEntryKeysOfAJurorAndOfAnOrganiserWhileThereIsAJury(t *testing.T) {
	actor, eventID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	keysOf := func(uc event.IUseCase) []authz.Key {
		w := httptest.NewRecorder()
		jurorRouter(uc, actor).ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/events/"+eventID.String()+"/manage/access", nil))
		var body struct{ Data struct{ Keys []authz.Key } }
		if err := json.Unmarshal(w.Body.Bytes(), &body); err != nil || w.Code != http.StatusOK {
			t.Fatalf("status %d: %s", w.Code, w.Body.String())
		}
		return body.Data.Keys
	}
	juror := keysOf(jurorUC{fairPlayHTTPUC: &fairPlayHTTPUC{}, jury: true, holds: true})
	for _, k := range juror {
		if !slices.Contains([]authz.Key{authz.EventRead, authz.EventStatsSensitiveRead, authz.EventVerdictsDecide}, k) {
			t.Errorf("a juror is told the key %s, beyond the page of the jury", k)
		}
	}
	if !slices.Contains(juror, authz.EventVerdictsDecide) || len(juror) != 3 {
		t.Errorf("a juror's keys: %v", juror)
	}
}

// An organiser (of today's gate) with a jury present loses the decision key from the list, and gets it back with no jury.
type organiserUC struct {
	jurorUC
	keys []authz.Key
}

func (u organiserUC) RequireReadEvent(context.Context, uuid.UUID, uuid.UUID) error { return nil }
func (u organiserUC) EventKeys(context.Context, uuid.UUID, rbac.Claims) ([]authz.Key, error) {
	return u.keys, nil
}

func TestAnOrganiserIsNotOfferedTheDecisionWhileThereIsAJury(t *testing.T) {
	actor, eventID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	keys := []authz.Key{authz.EventRead, authz.EventVerdictsDecide, authz.EventStatsSensitiveRead}
	has := func(jury bool) bool {
		uc := organiserUC{jurorUC: jurorUC{fairPlayHTTPUC: &fairPlayHTTPUC{}, jury: jury}, keys: keys}
		w := httptest.NewRecorder()
		jurorRouter(uc, actor).ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/events/"+eventID.String()+"/manage/access", nil))
		var body struct{ Data struct{ Keys []authz.Key } }
		if err := json.Unmarshal(w.Body.Bytes(), &body); err != nil || w.Code != http.StatusOK {
			t.Fatalf("status %d: %s", w.Code, w.Body.String())
		}
		return slices.Contains(body.Data.Keys, authz.EventVerdictsDecide)
	}
	if !has(false) {
		t.Error("with no jury the organiser keeps the decision key of today's gate")
	}
	if has(true) {
		t.Error("with a jury the organiser who is no juror is offered the decision")
	}
}
