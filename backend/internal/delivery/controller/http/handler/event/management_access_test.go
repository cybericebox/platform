package event_test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/authz"
	"github.com/cybericebox/platform/backend/internal/authz/rights"
	eventHandler "github.com/cybericebox/platform/backend/internal/delivery/controller/http/handler/event"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	eventManagerModel "github.com/cybericebox/platform/backend/internal/model/eventManager"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	eventUseCase "github.com/cybericebox/platform/backend/internal/useCase/event"
)

// accessContractUC answers the checks of the handlers: readErr for a right that only looks, manageErr for one that
// changes or reveals.
type accessContractUC struct {
	// searchedAnswers: what the last list was asked to search.
	searchedAnswers bool
	eventHandler.IUseCase
	readErr   error
	manageErr error
	keys      []authz.Key
}

var lookingRights = map[rights.Right]bool{
	rights.EventOpen: true, rights.EventParticipantsView: true, rights.EventLabsView: true,
}

func (u *accessContractUC) RequireEventRight(_ context.Context, _, _ uuid.UUID, right rights.Right) error {
	if lookingRights[right] {
		return u.readErr
	}
	return u.manageErr
}

// Grants makes the fixture the source of the checks that ask the checker of the request.
func (u *accessContractUC) Grants(context.Context, uuid.UUID) (rights.Grants, error) {
	if u.manageErr != nil {
		return rights.Grants{}, nil
	}
	return rights.Grants{All: []rights.Grant{{Full: true}}}, nil
}

// No question of a form is sensitive in these fixtures.
func (u *accessContractUC) SensitiveRegistrationKeys(context.Context, uuid.UUID) (map[string]bool, error) {
	return nil, nil
}

func (u *accessContractUC) SensitiveFormKeys(context.Context, uuid.UUID, uuid.UUID) (map[string]bool, error) {
	return nil, nil
}

func (u *accessContractUC) SensitiveTeamKeys(context.Context, uuid.UUID) (map[string]bool, error) {
	return nil, nil
}

func (u *accessContractUC) EventKeys(context.Context, uuid.UUID, rbac.Claims) ([]authz.Key, error) {
	return u.keys, nil
}

func (u *accessContractUC) RequireReadEvent(context.Context, uuid.UUID, uuid.UUID) error {
	return u.readErr
}

// checkerOf is the checker of a request whose caller holds what the fixture says.
func checkerOf(u *accessContractUC) *rights.Checker {
	return rights.NewChecker(u, rights.FactorsOff, nil)
}

// routerAs is testEventCRUDRouter with the caller's rights read from the fixture.
func routerAs(u eventHandler.IUseCase, fixture *accessContractUC, actor uuid.UUID) *gin.Engine {
	gin.SetMode(gin.TestMode)
	router := gin.New()
	router.Use(response.WithErrorHandler, func(ctx *gin.Context) {
		reqCtx := rbac.ContextWithCurrentUserSession(ctx.Request.Context(), rbac.Claims{UserID: actor, Role: rbac.RoleUser})
		ctx.Request = ctx.Request.WithContext(rights.WithChecker(reqCtx, checkerOf(fixture)))
		ctx.Next()
	})
	eventHandler.NewEventAPIHandler(u, allowEventCRUD{}).Init(router.Group("api"))
	return router
}

func TestManagementAccessReportsWhatTheCallerMayDo(t *testing.T) {
	actor, eventID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	url := "/api/events/" + eventID.String() + "/manage/access"
	forbidden := eventManagerModel.ErrEventManagementForbidden.Err()
	for _, tc := range []struct {
		name      string
		manageErr error
		may       bool
	}{
		{name: "holds the rights", may: true},
		{name: "only looks", manageErr: forbidden},
	} {
		t.Run(tc.name, func(t *testing.T) {
			u := &accessContractUC{manageErr: tc.manageErr}
			w := httptest.NewRecorder()
			routerAs(&eventCRUDContractUC{IUseCase: u}, u, actor).ServeHTTP(w, httptest.NewRequest(http.MethodGet, url, nil))
			if w.Code != http.StatusOK {
				t.Fatalf("status=%d body=%s", w.Code, w.Body.String())
			}
			var body struct {
				Data struct {
					CanManage, CanExport bool
					Keys                 []authz.Key
				}
			}
			if err := json.Unmarshal(w.Body.Bytes(), &body); err != nil || body.Data.CanManage != tc.may || body.Data.CanExport != tc.may {
				t.Fatalf("access response=%s error=%v", w.Body.String(), err)
			}
			// Keys is always a list, so the frontend never meets null.
			if body.Data.Keys == nil {
				t.Fatalf("keys are null: %s", w.Body.String())
			}
		})
	}
}

func (u *accessContractUC) SolutionAttemptRightAnswers(context.Context, uuid.UUID, uuid.UUID) ([]string, error) {
	return []string{}, nil
}

func (u *accessContractUC) SolutionAttemptAnswer(context.Context, uuid.UUID, uuid.UUID, *uuid.UUID) (string, error) {
	return "flag{sent}", nil
}

func (u *accessContractUC) ListSolutionAttempts(_ context.Context, f eventUseCase.ListSolutionAttemptsFilter) (eventUseCase.SolutionAttemptsListResult, error) {
	u.searchedAnswers = f.SearchAnswers
	points := int32(100)
	return eventUseCase.SolutionAttemptsListResult{Total: 1, Items: []eventUseCase.SolutionAttemptView{{ID: uuid.Must(uuid.NewV7()), Answer: "flag{sent}", Correct: true, Points: &points}}}, nil
}

func TestSolutionAttemptsShowAnswersOnlyWithTheRight(t *testing.T) {
	actor, eventID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	url := "/api/events/" + eventID.String() + "/manage/solution-attempts"
	for _, tc := range []struct {
		name        string
		manageErr   error
		withAnswers bool
	}{
		{name: "holds event.answers.view", withAnswers: true},
		{name: "does not", manageErr: eventManagerModel.ErrEventManagementForbidden.Err()},
	} {
		t.Run(tc.name, func(t *testing.T) {
			u := &accessContractUC{manageErr: tc.manageErr}
			w := httptest.NewRecorder()
			routerAs(&eventCRUDContractUC{IUseCase: u}, u, actor).ServeHTTP(w, httptest.NewRequest(http.MethodGet, url+"?search=flag%7Bsent%7D", nil))
			if w.Code != http.StatusOK {
				t.Fatalf("status=%d body=%s", w.Code, w.Body.String())
			}
			// The sent text is never in the list, and it is searched only for who may read it.
			if strings.Contains(w.Body.String(), "flag{sent}") || strings.Contains(w.Body.String(), "ExpectedFlag") || u.searchedAnswers != tc.withAnswers {
				t.Fatalf("searched=%v want %v: %s", u.searchedAnswers, tc.withAnswers, w.Body.String())
			}
			var body struct {
				Data struct {
					Items []struct {
						AnswerAvailable bool
						Points          *int32
					}
				}
			}
			if err := json.Unmarshal(w.Body.Bytes(), &body); err != nil || len(body.Data.Items) != 1 {
				t.Fatalf("response=%s error=%v", w.Body.String(), err)
			}
			item := body.Data.Items[0]
			if item.AnswerAvailable != tc.withAnswers {
				t.Fatalf("answers available=%v, want %v: %s", item.AnswerAvailable, tc.withAnswers, w.Body.String())
			}
			one := httptest.NewRecorder()
			routerAs(&eventCRUDContractUC{IUseCase: u}, u, actor).ServeHTTP(one, httptest.NewRequest(http.MethodGet, url+"/"+uuid.Must(uuid.NewV7()).String()+"/answer", nil))
			if (one.Code == http.StatusOK) != tc.withAnswers || strings.Contains(one.Body.String(), "flag{sent}") != tc.withAnswers {
				t.Fatalf("one answer: %d %s", one.Code, one.Body.String())
			}
			if item.Points == nil || *item.Points != 100 {
				t.Fatalf("points missing: %s", w.Body.String())
			}
		})
	}
}

func (u *accessContractUC) GetManageResults(context.Context, uuid.UUID) (eventUseCase.ManageResultsView, error) {
	return eventUseCase.ManageResultsView{}, nil
}
