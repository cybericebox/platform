package event

import (
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"
	"github.com/rs/zerolog/log"

	"github.com/cybericebox/platform/backend/internal/authz"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	eventUseCase "github.com/cybericebox/platform/backend/internal/useCase/event"
)

type (
	overviewResponse struct {
		Numbers   overviewNumbers   `json:"Numbers"`
		Attention overviewAttention `json:"Attention"`
		// ResultsSeenByParticipants and the lists are null without the right to their page.
		ResultsSeenByParticipants *bool           `json:"ResultsSeenByParticipants"`
		NewPeople                 []overviewNews  `json:"NewPeople"`
		Top                       []overviewPlace `json:"Top"`
		Recent                    []overviewDone  `json:"Recent"`
	}
	overviewNumbers struct {
		Participants *int64 `json:"Participants"`
		Teams        *int64 `json:"Teams"`
		Modules      *int64 `json:"Modules"`
		Tasks        *int64 `json:"Tasks"`
		Organisers   *int64 `json:"Organisers"`
		Pages        *int64 `json:"Pages"`
		Solves       *int64 `json:"Solves"`
		Answers      *int64 `json:"Answers"`
	}
	overviewAttention struct {
		ModulesNoShowing *overviewNames      `json:"ModulesNoShowing"`
		TasksHintsOff    *overviewNames      `json:"TasksHintsOff"`
		Violations       *overviewViolations `json:"Violations"`
		Reports          *overviewReports    `json:"Reports"`
		TeamsIdle        *overviewTeams      `json:"TeamsIdle"`
	}
	overviewNames struct {
		Count int64    `json:"Count"`
		Names []string `json:"Names"`
	}
	overviewViolations struct {
		Count    int64      `json:"Count"`
		Rule     string     `json:"Rule"`
		TeamName string     `json:"TeamName"`
		CaseID   *uuid.UUID `json:"CaseID"`
	}
	overviewReports struct {
		Count    int64      `json:"Count"`
		TeamName string     `json:"TeamName"`
		At       *time.Time `json:"At"`
		ReportID *uuid.UUID `json:"ReportID"`
	}
	overviewTeams struct {
		Count   int64       `json:"Count"`
		Names   []string    `json:"Names"`
		TeamIDs []uuid.UUID `json:"TeamIDs"`
	}
	overviewNews struct {
		At       time.Time `json:"At"`
		Kind     string    `json:"Kind"`
		TeamName string    `json:"TeamName"`
		Count    int64     `json:"Count"`
	}
	overviewPlace struct {
		Rank   int32     `json:"Rank"`
		TeamID uuid.UUID `json:"TeamID"`
		Name   string    `json:"Name"`
		Points int64     `json:"Points"`
	}
	overviewDone struct {
		At         time.Time `json:"At"`
		Kind       string    `json:"Kind"`
		TeamName   string    `json:"TeamName"`
		ObjectName string    `json:"ObjectName"`
		Count      int64     `json:"Count"`
	}
)

// overviewRights asks, for every block of the front page, the very rule of the page it stands for.
func (h *Handler) overviewRights(ctx *gin.Context, eventID, userID uuid.UUID) eventUseCase.OverviewRights {
	id := eventID.String()
	param := func(string) string { return id }
	may := func(path string, key authz.Key) bool {
		allowed, err := h.prot.Allows(ctx.Request.Context(), userID, "/api/events/:id/manage/"+path, authz.AnyOf(authz.SourceEventParam("id"), key), param)
		if err != nil {
			log.Warn().Err(err).Str("path", path).Msg("Overview: cannot check a right")
		}
		return err == nil && allowed
	}
	return eventUseCase.OverviewRights{
		Participants: may("participants", authz.EventParticipantsList), Teams: may("teams", authz.EventTeamsRead),
		Modules: may("exercises", authz.EventTasksList), Showing: may("showing", authz.EventTasksRead),
		Organisers: may("staff", authz.EventStaffRead), Pages: may("pages", authz.EventPagesRead),
		Attempts: may("solution-attempts", authz.EventAttemptsRead), Cases: may("fairplay/cases", authz.EventStatsSensitiveRead),
		Results: may("results", authz.EventScoreboardRead), Journal: may("journal", authz.EventJournalRead),
	}
}

// getOverview godoc
// @Summary Read the front page of the organisers' panel
// @Description Every block is filled only for who may open the page it stands for; otherwise it is null.
// @Tags events
// @Produce json
// @Param id path string true "event ID"
// @Success 200 {object} response.Response{data=overviewResponse}
// @Router /events/{id}/manage/overview [get]
func (h *Handler) getOverview(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	claims, ok := rbac.CurrentUserSessionFromContext(ctx.Request.Context())
	if !ok {
		response.AbortWithUnauthenticated(ctx)
		return
	}
	may := h.overviewRights(ctx, eventID, claims.UserID)
	if may.Cases {
		jury, err := h.useCase.SeesJuryReportsOnly(ctx, eventID, claims.UserID)
		if err != nil {
			response.AbortWithError(ctx, err)
			return
		}
		may.JuryOnly = jury
	}
	view, err := h.useCase.GetManagerOverview(ctx, eventID, may)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, toOverviewResponse(view))
}

func toOverviewResponse(v eventUseCase.OverviewView) overviewResponse {
	out := overviewResponse{Numbers: overviewNumbers(v.Numbers), ResultsSeenByParticipants: v.ResultsSeenByParticipants}
	a := v.Attention
	out.Attention = overviewAttention{ModulesNoShowing: (*overviewNames)(a.ModulesNoShowing), TasksHintsOff: (*overviewNames)(a.TasksHintsOff),
		Violations: (*overviewViolations)(a.Violations), Reports: (*overviewReports)(a.Reports), TeamsIdle: (*overviewTeams)(a.TeamsIdle)}
	// A list the caller may not read stays null; an empty one is [].
	if v.NewPeople != nil {
		out.NewPeople = make([]overviewNews, 0, len(v.NewPeople))
		for _, item := range v.NewPeople {
			out.NewPeople = append(out.NewPeople, overviewNews(item))
		}
	}
	if v.Top != nil {
		out.Top = make([]overviewPlace, 0, len(v.Top))
		for _, item := range v.Top {
			out.Top = append(out.Top, overviewPlace(item))
		}
	}
	if v.Recent != nil {
		out.Recent = make([]overviewDone, 0, len(v.Recent))
		for _, item := range v.Recent {
			out.Recent = append(out.Recent, overviewDone(item))
		}
	}
	return out
}
