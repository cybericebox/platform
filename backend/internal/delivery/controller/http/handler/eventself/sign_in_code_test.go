package eventself

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/middleware"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	authModel "github.com/cybericebox/platform/backend/internal/model/auth"
	authUseCase "github.com/cybericebox/platform/backend/internal/useCase/auth"
)

type fakeSignIn struct {
	got []authUseCase.EventCodeSignIn
	err error
}

func (f *fakeSignIn) EventCodeSignInEnabled(context.Context, uuid.UUID) (bool, error) {
	return true, nil
}

func (f *fakeSignIn) SignInWithEventCode(_ context.Context, in authUseCase.EventCodeSignIn) (string, error) {
	f.got = append(f.got, in)
	return "session-cookie", f.err
}

func (f *fakeSignIn) GetEventProfileStep(context.Context, uuid.UUID) (authUseCase.EventProfileStep, error) {
	return authUseCase.EventProfileStep{}, nil
}

func (f *fakeSignIn) CompleteEventProfileStep(context.Context, uuid.UUID, string, string, []string) error {
	return nil
}

func TestSignInByCodeRoutes(t *testing.T) {
	gin.SetMode(gin.TestMode)
	eventID := uuid.Must(uuid.NewV7())
	signIn := &fakeSignIn{}
	var opened []string
	tenant := gin.HandlerFunc(func(ctx *gin.Context) {
		ctx.Request = ctx.Request.WithContext(middleware.ContextWithEventTenant(ctx.Request.Context(), middleware.EventTenant{EventID: eventID, Public: true, Open: true}))
	})
	router := gin.New()
	router.Use(response.WithErrorHandler)
	NewEventSelfAPIHandler(fakeUseCase{}, allowAllProtection{}).
		WithSignInByCode(signIn, func(_ *gin.Context, value string) { opened = append(opened, value) }, tenant).
		initSignInCode(router.Group("api"), tenant)
	post := func(body string, cookie *http.Cookie) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodPost, "/api/events/self/sign-in-code", strings.NewReader(body))
		req.RemoteAddr = "203.0.113.9:1000"
		if cookie != nil {
			req.AddCookie(cookie)
		}
		w := httptest.NewRecorder()
		router.ServeHTTP(w, req)
		return w
	}

	status := httptest.NewRecorder()
	router.ServeHTTP(status, httptest.NewRequest(http.MethodGet, "/api/events/self/sign-in-code", nil))
	if status.Code != http.StatusOK || !strings.Contains(status.Body.String(), `"Enabled":true`) {
		t.Fatalf("status %d %s", status.Code, status.Body.String())
	}

	w := post(`{"Code":"k7mp-4xrt"}`, nil)
	cookies := w.Result().Cookies()
	if w.Code != http.StatusOK || len(opened) != 1 || opened[0] != "session-cookie" || len(cookies) != 1 || cookies[0].Name != signInCodeBrowserCookie {
		t.Fatalf("first try %d %v %v", w.Code, opened, cookies)
	}
	if c := cookies[0]; !c.HttpOnly || !c.Secure || c.SameSite != http.SameSiteStrictMode || c.Value == "" {
		t.Errorf("browser cookie %+v", c)
	}
	// The same browser keeps its name, and a refusal opens nothing.
	signIn.err = authModel.ErrAuthEntryCodeInvalid.Err()
	w = post(`{"Code":"AAAA-AAAA"}`, cookies[0])
	if w.Code != http.StatusBadRequest || len(opened) != 1 || len(w.Result().Cookies()) != 0 {
		t.Errorf("wrong code %d %v", w.Code, opened)
	}
	first, second := signIn.got[0], signIn.got[1]
	if first.EventID != eventID || first.Code != "k7mp-4xrt" || first.Address != "203.0.113.9" || first.Browser != second.Browser {
		t.Errorf("tries %+v %+v", first, second)
	}
	if w = post(`{}`, nil); w.Code != http.StatusBadRequest || len(signIn.got) != 2 {
		t.Errorf("no code %d", w.Code)
	}
}

// A closed event and a tag without an event say and do the same: codes are offered, a try is counted against the
// event or a stand-in of the tag.
func TestSignInByCodeOfAHiddenSite(t *testing.T) {
	gin.SetMode(gin.TestMode)
	closed := uuid.Must(uuid.NewV7())
	signIn := &fakeSignIn{err: authModel.ErrAuthEntryCodeInvalid.Err()}
	answers := []string{}
	for _, tenant := range []middleware.EventTenant{{EventID: closed, Tag: "closed", Open: true}, {Tag: "nothing"}} {
		site := gin.HandlerFunc(func(ctx *gin.Context) {
			ctx.Request = ctx.Request.WithContext(middleware.ContextWithEventTenant(ctx.Request.Context(), tenant))
		})
		router := gin.New()
		router.Use(response.WithErrorHandler)
		NewEventSelfAPIHandler(fakeUseCase{}, allowAllProtection{}).WithSignInByCode(signIn, func(*gin.Context, string) {}, site).initSignInCode(router.Group("api"), site)
		status := httptest.NewRecorder()
		router.ServeHTTP(status, httptest.NewRequest(http.MethodGet, "/api/events/self/sign-in-code", nil))
		tried := httptest.NewRecorder()
		router.ServeHTTP(tried, httptest.NewRequest(http.MethodPost, "/api/events/self/sign-in-code", strings.NewReader(`{"Code":"AAAA-AAAA"}`)))
		answers = append(answers, status.Body.String()+tried.Body.String())
	}
	if answers[0] != answers[1] {
		t.Errorf("answers differ: %v", answers)
	}
	first, second := signIn.got[0], signIn.got[1]
	if first.EventID != closed || !first.Hidden || second.EventID == uuid.Nil || second.EventID == closed || !second.Hidden {
		t.Errorf("tries %+v %+v", first, second)
	}
}
