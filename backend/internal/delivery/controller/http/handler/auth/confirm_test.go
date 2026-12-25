package auth_test

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	secondFactorModel "github.com/cybericebox/platform/backend/internal/model/secondFactor"
)

// The email change asks for the confirmation before the bot-check token is used, so the client repeats the same
// request. A request with a password is left to the use case.
func TestRequestEmailChange_AsksForTheConfirmationBeforeTheBotCheck(t *testing.T) {
	cases := map[string]struct {
		body      string
		refusal   error
		wantCode  int
		wantAsked int
	}{
		"not confirmed":   {`{"Email":"a@b.test","RecaptchaToken":"t"}`, secondFactorModel.ErrStepUpRequired.Err(), http.StatusUnauthorized, 1},
		"confirmed":       {`{"Email":"a@b.test","RecaptchaToken":"t"}`, nil, http.StatusOK, 1},
		"with a password": {`{"Email":"a@b.test","CurrentPassword":"Secret!1"}`, secondFactorModel.ErrStepUpRequired.Err(), http.StatusOK, 0},
	}
	for name, c := range cases {
		t.Run(name, func(t *testing.T) {
			uc := &fakeUC{confirmErr: c.refusal}
			r := passkeyRouter(uc, &fakeProt{}, true)
			w := httptest.NewRecorder()
			r.ServeHTTP(w, httptest.NewRequest(http.MethodPost, "/api/auth/account/email", strings.NewReader(c.body)))
			if w.Code != c.wantCode || uc.confirmAsked != c.wantAsked {
				t.Fatalf("want %d and %d checks, got %d and %d: %s", c.wantCode, c.wantAsked, w.Code, uc.confirmAsked, w.Body)
			}
		})
	}
}
