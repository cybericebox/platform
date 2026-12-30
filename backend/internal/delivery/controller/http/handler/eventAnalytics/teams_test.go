package eventAnalytics

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventAnalyticsRepo"
	eventAnalyticsModel "github.com/cybericebox/platform/backend/internal/model/eventAnalytics"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	eventAnalyticsUseCase "github.com/cybericebox/platform/backend/internal/useCase/eventAnalytics"
)

type teamUseCase struct {
	IUseCase
	people bool
}

func (f teamUseCase) EventAnalyticsAccess(context.Context, uuid.UUID, rbac.Claims) (eventAnalyticsModel.Access, error) {
	return eventAnalyticsModel.Access{Sections: true, People: f.people}, nil
}

func (teamUseCase) GetEventAnalyticsTeam(context.Context, uuid.UUID, uuid.UUID) (eventAnalyticsUseCase.TeamDetailView, error) {
	return eventAnalyticsUseCase.TeamDetailView{Members: []eventAnalyticsRepo.TeamMember{{Name: "Olena", Solved: []string{"Web 1"}}}}, nil
}

func (teamUseCase) GetEventAnalyticsStory(context.Context, uuid.UUID) (eventAnalyticsUseCase.StoryView, error) {
	return eventAnalyticsUseCase.StoryView{Participants: []eventAnalyticsUseCase.StoryParticipantView{{Name: "Olena"}}}, nil
}

// The story names its best participants only to a viewer who may see people.
func TestStoryHidesParticipantsWithoutThePeopleAccess(t *testing.T) {
	for _, people := range []bool{false, true} {
		gin.SetMode(gin.TestMode)
		router := gin.New()
		router.Use(func(ctx *gin.Context) {
			ctx.Request = ctx.Request.WithContext(rbac.ContextWithCurrentUserSession(ctx.Request.Context(), rbac.Claims{UserID: uuid.Must(uuid.NewV7()), Role: rbac.RoleUser}))
		}, response.WithErrorHandler)
		NewEventAnalyticsAPIHandler(teamUseCase{people: people}, allowAll{}).Init(router.Group("api"))
		w := httptest.NewRecorder()
		router.ServeHTTP(w, httptest.NewRequest(http.MethodGet, analyticsURL("report"), nil))
		if strings.Contains(w.Body.String(), "Olena") != people {
			t.Fatalf("people=%v: %s", people, w.Body.String())
		}
	}
}

// The members of a team are named only to a viewer who may see people.
func TestTeamHidesMembersWithoutThePeopleAccess(t *testing.T) {
	for _, people := range []bool{false, true} {
		gin.SetMode(gin.TestMode)
		router := gin.New()
		router.Use(func(ctx *gin.Context) {
			ctx.Request = ctx.Request.WithContext(rbac.ContextWithCurrentUserSession(ctx.Request.Context(), rbac.Claims{UserID: uuid.Must(uuid.NewV7()), Role: rbac.RoleUser}))
		}, response.WithErrorHandler)
		NewEventAnalyticsAPIHandler(teamUseCase{people: people}, allowAll{}).Init(router.Group("api"))
		w := httptest.NewRecorder()
		router.ServeHTTP(w, httptest.NewRequest(http.MethodGet, analyticsURL("teams/"+uuid.Must(uuid.NewV7()).String()), nil))
		var body struct {
			Data teamDetailResponse `json:"data"`
		}
		if err := json.Unmarshal(w.Body.Bytes(), &body); err != nil {
			t.Fatal(err)
		}
		if body.Data.PeopleHidden == people || (len(body.Data.Members) == 1) != people {
			t.Fatalf("people=%v: %s", people, w.Body.String())
		}
	}
}
