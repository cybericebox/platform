package event_test

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	eventHandler "github.com/cybericebox/backend/internal/delivery/controller/http/handler/event"
	"github.com/cybericebox/backend/internal/delivery/controller/http/response"
	eventManagerModel "github.com/cybericebox/backend/internal/model/eventManager"
	"github.com/cybericebox/backend/internal/model/rbac"
)

// verdictUC answers the two questions of the rule: today's gate (an organiser of the event) and the jury.
type verdictUC struct {
	eventHandler.IUseCase
	organiser bool
	jury      bool
	holds     bool
}

func (u verdictUC) RequireManageEvent(context.Context, uuid.UUID, uuid.UUID) error {
	if u.organiser {
		return nil
	}
	return eventManagerModel.ErrEventManagementForbidden.Err()
}

func (u verdictUC) VerdictHolder(context.Context, uuid.UUID) (bool, bool, error) {
	return u.jury, u.holds, nil
}

// In the gate mode the decision of a case is today's gate while the event has no jury, and the jury's alone as soon as it has one.
func TestRequireVerdictInTheGateMode(t *testing.T) {
	gin.SetMode(gin.TestMode)
	eventID, caseID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	for _, tc := range []struct {
		name string
		uc   verdictUC
		pass bool
	}{
		{"no jury: an organiser decides as today", verdictUC{organiser: true}, true},
		{"no jury: a stranger does not", verdictUC{}, false},
		{"a jury exists: the organiser who is not a juror does not decide", verdictUC{organiser: true, jury: true}, false},
		{"a jury exists: a juror decides", verdictUC{jury: true, holds: true}, true},
		{"a jury exists: the owner who gave themself the role decides", verdictUC{organiser: true, jury: true, holds: true}, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			router := gin.New()
			router.Use(response.WithErrorHandler)
			actor := uuid.Must(uuid.NewV7())
			router.Use(func(ctx *gin.Context) {
				ctx.Request = ctx.Request.WithContext(rbac.ContextWithCurrentUserSession(ctx.Request.Context(), rbac.Claims{UserID: actor, Role: rbac.RoleUser}))
				ctx.Next()
			})
			eventHandler.NewEventAPIHandler(tc.uc, allowEventCRUD{}).Init(router.Group("api"))
			// A body that is not JSON stops the request right after the gate: 403 is the gate refusing, 400 is the gate passing.
			for _, path := range []string{"decision", "revision"} {
				w := httptest.NewRecorder()
				router.ServeHTTP(w, httptest.NewRequest(http.MethodPost, "/api/events/"+eventID.String()+"/manage/fairplay/cases/"+caseID.String()+"/"+path, strings.NewReader("{")))
				want := http.StatusForbidden
				if tc.pass {
					want = http.StatusBadRequest
				}
				if w.Code != want {
					t.Fatalf("%s: status %d, want %d: %s", path, w.Code, want, w.Body.String())
				}
			}
		})
	}
}
