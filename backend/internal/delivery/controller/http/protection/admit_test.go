package protection_test

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/authz"
	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/config"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/errjournal"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/protection"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	authModel "github.com/cybericebox/platform/backend/internal/model/auth"
	errorJournal "github.com/cybericebox/platform/backend/internal/model/errorJournal"
	authUseCase "github.com/cybericebox/platform/backend/internal/useCase/auth"
)

type eventStore struct {
	event uuid.UUID
	role  rights.Grant
}

func (s eventStore) Grants(context.Context, uuid.UUID) (rights.Grants, error) {
	return rights.Grants{Events: map[uuid.UUID][]rights.Grant{s.event: {s.role}}}, nil
}
func (eventStore) ModuleOwner(context.Context, uuid.UUID) (uuid.UUID, error)   { return uuid.Nil, nil }
func (eventStore) FileModules(context.Context, uuid.UUID) ([]uuid.UUID, error) { return nil, nil }

type journalSink struct{ events []errorJournal.Event }

func (s *journalSink) Report(e errorJournal.Event) { s.events = append(s.events, e) }
func (s *journalSink) CountNotFound(string)        {}

// A stream that carries a part of another read asks the rule of that read.
func TestAllowsIsTheRuleOfTheRead(t *testing.T) {
	event := uuid.Must(uuid.NewV7())
	p := protection.New(protection.Dependencies{
		UseCase: &fakeUseCase{}, Config: config.AuthConfig{}, Factors: rights.FactorsOff,
		Rights: eventStore{event: event, role: rights.Grant{Rights: []rights.Right{rights.EventSee, rights.EventOpen, rights.EventTasksView, rights.EventTasksShow}}},
	})
	allows := func(path string, key authz.Key, id uuid.UUID) bool {
		got, err := p.Allows(context.Background(), uuid.Must(uuid.NewV7()), path,
			authz.AnyOf(authz.SourceEventParam("id"), key), func(string) string { return id.String() })
		if err != nil {
			t.Fatal(err)
		}
		return got
	}
	if !allows("/api/events/:id/manage/showing", authz.EventTasksRead, event) {
		t.Fatal("the right of the read opens the part")
	}
	if allows("/api/events/:id/manage/fairplay/reports", authz.EventStatsSensitiveRead, event) {
		t.Fatal("a part whose read is not held stays closed")
	}
	if allows("/api/events/:id/manage/showing", authz.EventTasksRead, uuid.Must(uuid.NewV7())) {
		t.Fatal("another event stays closed")
	}
}

// A route with a line in the table of rights opens by the rights at its event, and a right that needs a second factor
// waits for one.
func TestARouteOpensByTheRightsOfItsObject(t *testing.T) {
	gin.SetMode(gin.TestMode)
	const signIn = "/events/:id/manage/participants/:userID/sign-in-code"
	own, foreign := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	observer := rights.Grant{Rights: []rights.Right{rights.EventSee, rights.EventOpen}}
	for name, tc := range map[string]struct {
		role    rights.Grant
		event   uuid.UUID
		factors rights.Factors
		route   string
		want    int
	}{
		"held at the event":         {observer, own, rights.FactorsOff, "/events/:id/manage/name", http.StatusOK},
		"a foreign event":           {observer, foreign, rights.FactorsOff, "/events/:id/manage/name", http.StatusForbidden},
		"another right":             {rights.Grant{Rights: []rights.Right{rights.EventSee}}, own, rights.FactorsOff, "/events/:id/manage/name", http.StatusForbidden},
		"a route without a line":    {rights.Grant{}, own, rights.FactorsOff, "/events/:id/manage/nothing", http.StatusOK},
		"sleeps without a factor":   {rights.Grant{Full: true}, own, nil, signIn, http.StatusForbidden},
		"acts with a second factor": {rights.Grant{Full: true}, own, rights.FactorsOff, signIn, http.StatusOK},
	} {
		t.Run(name, func(t *testing.T) {
			p := protection.New(protection.Dependencies{
				UseCase: &fakeUseCase{sessionResult: &authUseCase.SessionAuthResult{Claims: authModel.AuthClaims{
					SessionID: uuid.Must(uuid.NewV7()), UserID: uuid.Must(uuid.NewV7())}}},
				Config:  config.AuthConfig{},
				Rights:  eventStore{event: own, role: tc.role},
				Factors: tc.factors,
			})
			r := gin.New()
			journal := &journalSink{}
			r.Use(errjournal.Middleware(journal), response.WithErrorHandler)
			method := http.MethodGet
			if tc.route == signIn {
				method = http.MethodPost
			}
			r.Handle(method, tc.route, p.Route(authz.AnyOf(authz.SourceEventParam("id"), authz.EventRead), p.RequirePermission("self")),
				func(c *gin.Context) { c.Status(http.StatusOK) })
			req := httptest.NewRequest(method, replaceID(tc.route, tc.event), nil)
			req.AddCookie(&http.Cookie{Name: authModel.SessionCookie, Value: "session"})
			w := httptest.NewRecorder()
			r.ServeHTTP(w, req)
			if w.Code != tc.want {
				t.Fatalf("got %d, want %d; %s", w.Code, tc.want, w.Body.String())
			}
			// A refused right is kept; a right waiting for a second factor is a step of the flow and is not.
			kept := tc.want == http.StatusForbidden && name != "sleeps without a factor"
			if kept != (len(journal.events) == 1) {
				t.Fatalf("journal = %+v, kept %v", journal.events, kept)
			}
		})
	}
}

// The journal keeps the right that opened the route: of alternatives the one the caller holds, and the first one the
// route names when nobody was let in.
func TestTheAuditKeepsTheRightThatLetTheRequestIn(t *testing.T) {
	gin.SetMode(gin.TestMode)
	const route = "/events/:id/manage/answer-files"
	event := uuid.Must(uuid.NewV7())
	for name, tc := range map[string]struct {
		held []rights.Right
		want string
	}{
		"the second alternative": {[]rights.Right{rights.EventSee, rights.EventOpen, rights.EventTeamsView, rights.EventTeamsEdit}, "event.teams.edit"},
		"the first alternative":  {[]rights.Right{rights.EventSee, rights.EventOpen, rights.EventParticipantsView, rights.EventParticipantsEdit}, "event.participants.edit"},
		"refused":                {[]rights.Right{rights.EventSee}, "event.participants.edit"},
	} {
		uc := &fakeUseCase{sessionResult: &authUseCase.SessionAuthResult{Claims: authModel.AuthClaims{
			SessionID: uuid.Must(uuid.NewV7()), UserID: uuid.Must(uuid.NewV7())}}}
		p := protection.New(protection.Dependencies{
			UseCase: uc, Factors: rights.FactorsOff,
			Rights: eventStore{event: event, role: rights.Grant{Rights: tc.held}},
		})
		r := gin.New()
		r.Use(response.WithErrorHandler)
		r.POST(route, p.Route(authz.AnyOf(authz.SourceEventParam("id"), authz.EventRead), p.RequirePermission("self")),
			func(c *gin.Context) { c.Status(http.StatusOK) })
		req := httptest.NewRequest(http.MethodPost, replaceID(route, event), nil)
		req.AddCookie(&http.Cookie{Name: authModel.SessionCookie, Value: "session"})
		r.ServeHTTP(httptest.NewRecorder(), req)
		if len(uc.auditEntries) != 1 || uc.auditEntries[0].Permission != tc.want {
			t.Errorf("%s: %+v, want %s", name, uc.auditEntries, tc.want)
		}
	}
}

// allStore gives full access.
type allStore struct{ eventStore }

func (allStore) Grants(context.Context, uuid.UUID) (rights.Grants, error) {
	return rights.Grants{All: []rights.Grant{{Full: true}}}, nil
}

func replaceID(route string, id uuid.UUID) string {
	return strings.Replace(route, ":id", id.String(), 1)
}
