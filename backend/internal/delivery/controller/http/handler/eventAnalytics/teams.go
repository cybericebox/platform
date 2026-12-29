package eventAnalytics

import (
	"context"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/authz"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	"github.com/cybericebox/platform/backend/internal/model/usertext"
	eventAnalyticsUseCase "github.com/cybericebox/platform/backend/internal/useCase/eventAnalytics"
)

// TeamsUseCase is the Teams part of IUseCase.
type TeamsUseCase interface {
	GetEventAnalyticsTeams(ctx context.Context, eventID uuid.UUID) (eventAnalyticsUseCase.TeamsView, error)
	GetEventAnalyticsTeam(ctx context.Context, eventID, teamID uuid.UUID) (eventAnalyticsUseCase.TeamDetailView, error)
}

func (h *Handler) initTeams(router *gin.RouterGroup) {
	analytics := router.Group("events/:id/manage/analytics", h.prot.RequirePermission(rbac.PermSelf))
	analytics.GET("teams", h.prot.Route(authz.AnyOf(authz.SourceEventParam("id"), authz.EventStatsRead), nil), h.teams)
	analytics.GET("teams/export.csv", h.prot.Route(authz.AnyOf(authz.SourceEventParam("id"), authz.EventExport).WithData(authz.EventStatsPeopleRead), nil), h.exportTeams)
	analytics.GET("teams/:teamID", h.prot.Route(authz.AnyOf(authz.SourceEventParam("id"), authz.EventStatsRead), nil), h.team)
}

type (
	teamsResponse struct {
		Teams []teamRowResponse `json:"Teams"`
		// Final: the event is over, nothing changes any more.
		Final bool `json:"Final"`
	}

	teamRowResponse struct {
		TeamID uuid.UUID `json:"TeamID"`
		Name   string    `json:"Name"`
		// LastActionAt is null while the team has done nothing.
		LastActionAt *time.Time `json:"LastActionAt"`
		Solved       int64      `json:"Solved"`
		Tasks        int64      `json:"Tasks"`
		Wrong        int64      `json:"Wrong"`
		Hints        int64      `json:"Hints"`
		// Hidden: a hidden team, listed and marked as hidden; Moderators: it is the organisers' one.
		Hidden     bool `json:"Hidden"`
		Moderators bool `json:"Moderators"`
	}

	teamDetailResponse struct {
		Team    teamRowResponse      `json:"Team"`
		Modules []teamModuleResponse `json:"Modules"`
		Stuck   []teamStuckResponse  `json:"Stuck"`
		// PeopleHidden: the viewer may not see people; Members is empty then.
		PeopleHidden bool                 `json:"PeopleHidden"`
		Members      []teamMemberResponse `json:"Members"`
		Actions      []teamActionResponse `json:"Actions"`
	}

	teamModuleResponse struct {
		ModuleID uuid.UUID `json:"ModuleID"`
		Name     string    `json:"Name"`
		Solved   int64     `json:"Solved"`
		Tasks    int64     `json:"Tasks"`
	}

	teamStuckResponse struct {
		ChallengeID uuid.UUID `json:"ChallengeID"`
		Name        string    `json:"Name"`
		Wrong       int64     `json:"Wrong"`
		LastAt      time.Time `json:"LastAt"`
	}

	teamMemberResponse struct {
		UserID uuid.UUID `json:"UserID"`
		Name   string    `json:"Name"`
		Solved []string  `json:"Solved"`
	}

	teamActionResponse struct {
		Kind        string    `json:"Kind" enums:"solved,wrong,hint,opened"`
		ChallengeID uuid.UUID `json:"ChallengeID"`
		Challenge   string    `json:"Challenge"`
		At          time.Time `json:"At"`
	}
)

// teams godoc
// @Summary Every competing team with what it solved and when it last did anything
// @Description In an individual event the teams are the participants. Hidden and not admitted teams are absent.
// @Tags event-analytics
// @Produce json
// @Param id path string true "event ID"
// @Success 200 {object} response.Response{data=teamsResponse}
// @Router /events/{id}/manage/analytics/teams [get]
func (h *Handler) teams(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	v, err := h.useCase.GetEventAnalyticsTeams(ctx, eventID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	out := teamsResponse{Teams: make([]teamRowResponse, 0, len(v.Teams)), Final: v.Final}
	for _, t := range v.Teams {
		out.Teams = append(out.Teams, toTeamRowResponse(t))
	}
	response.AbortWithData(ctx, out)
}

func toTeamRowResponse(t eventAnalyticsUseCase.TeamRowView) teamRowResponse {
	return teamRowResponse{TeamID: t.TeamID, Name: t.Name, LastActionAt: t.LastActionAt, Solved: t.Solved, Tasks: t.Tasks, Wrong: t.Wrong, Hints: t.Hints, Hidden: t.Hidden, Moderators: usertext.IsOrganisersTeam(t.Name)}
}

// team godoc
// @Summary One competing team: progress by module, unsolved tasks with wrong answers, members and latest actions
// @Description The members are left out for a viewer who may not see people. No answer texts.
// @Tags event-analytics
// @Produce json
// @Param id path string true "event ID"
// @Param teamID path string true "team ID"
// @Success 200 {object} response.Response{data=teamDetailResponse}
// @Router /events/{id}/manage/analytics/teams/{teamID} [get]
func (h *Handler) team(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	teamID, err := uuid.FromString(ctx.Param("teamID"))
	if err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	access, ok := h.viewerAccess(ctx)
	if !ok {
		return
	}
	v, err := h.useCase.GetEventAnalyticsTeam(ctx, eventID, teamID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	out := teamDetailResponse{
		Team:         toTeamRowResponse(v.Team),
		Modules:      make([]teamModuleResponse, 0, len(v.Modules)),
		Stuck:        make([]teamStuckResponse, 0, len(v.Stuck)),
		PeopleHidden: !access.People,
		Members:      []teamMemberResponse{},
		Actions:      make([]teamActionResponse, 0, len(v.Actions)),
	}
	for _, m := range v.Modules {
		out.Modules = append(out.Modules, teamModuleResponse{ModuleID: m.ModuleID, Name: m.Name, Solved: m.Solved, Tasks: m.Tasks})
	}
	for _, s := range v.Stuck {
		out.Stuck = append(out.Stuck, teamStuckResponse{ChallengeID: s.ChallengeID, Name: s.Name, Wrong: s.Wrong, LastAt: s.LastAt})
	}
	if access.People {
		for _, m := range v.Members {
			out.Members = append(out.Members, teamMemberResponse{UserID: m.UserID, Name: m.Name, Solved: append([]string{}, m.Solved...)})
		}
	}
	for _, a := range v.Actions {
		out.Actions = append(out.Actions, teamActionResponse{Kind: a.Kind, ChallengeID: a.ChallengeID, Challenge: a.Challenge, At: a.At})
	}
	response.AbortWithData(ctx, out)
}

// exportTeams godoc
// @Summary The teams as CSV (UTF-8 with BOM)
// @Tags event-analytics
// @Produce text/csv
// @Param id path string true "event ID"
// @Success 200 {file} file "CSV"
// @Router /events/{id}/manage/analytics/teams/export.csv [get]
func (h *Handler) exportTeams(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	v, err := h.useCase.GetEventAnalyticsTeams(ctx, eventID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	w := startAnalyticsCSV(ctx, "teams")
	_ = w.Write([]string{usertext.ColTeam, usertext.ColSolved, usertext.ColTasks, usertext.ColWrongAttempts, usertext.ColHints, usertext.ColLastActivityUTC})
	for _, t := range v.Teams {
		_ = w.Write([]string{csvCellText(t.Name), strconv.FormatInt(t.Solved, 10), strconv.FormatInt(t.Tasks, 10),
			strconv.FormatInt(t.Wrong, 10), strconv.FormatInt(t.Hints, 10), csvTimePtr(t.LastActionAt)})
	}
	w.Flush()
}
