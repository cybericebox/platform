// Package eventAnalytics is the HTTP delivery of event analytics
// (docs/EVENT-ANALYTICS.md): GET /events/{id}/manage/analytics/*. Every
// route is gated twice: PermSelf on the group, then the §7 analytics access
// of the viewer for this event (requireSections / requireSensitive / requireExport).
package eventAnalytics

import (
	"context"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/authz"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	eventAnalyticsModel "github.com/cybericebox/platform/backend/internal/model/eventAnalytics"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	eventAnalyticsUseCase "github.com/cybericebox/platform/backend/internal/useCase/eventAnalytics"
)

type (
	Handler struct {
		useCase IUseCase
		prot    IProtection
	}

	IProtection interface {
		RequirePermission(required rbac.Permission) gin.HandlerFunc
		Route(decl authz.Decl, legacy gin.HandlerFunc) gin.HandlerFunc
	}

	IUseCase interface {
		EventAnalyticsAccess(ctx context.Context, eventID uuid.UUID, viewer rbac.Claims) (eventAnalyticsModel.Access, error)
		TasksUseCase
		StandsUseCase
		LabTelemetryUseCase
		UsageUseCase
		IntegrityUseCase
		ReportUseCase
		FilesUseCase
		ParticipantsUseCase
		ProgressUseCase
		TeamsUseCase
		GetEventAnalyticsOverview(ctx context.Context, eventID uuid.UUID, from, to *time.Time) (eventAnalyticsUseCase.OverviewView, error)
	}
)

func NewEventAnalyticsAPIHandler(useCase IUseCase, prot IProtection) *Handler {
	return &Handler{useCase: useCase, prot: prot}
}

func (h *Handler) Init(router *gin.RouterGroup) {
	analytics := router.Group("events/:id/manage/analytics", h.prot.RequirePermission(rbac.PermSelf))
	{
		analytics.GET("access", h.prot.Route(authz.AnyOf(authz.SourceEventParam("id"), authz.EventStatsRead, authz.EventStatsSensitiveRead), nil), h.access)
		analytics.GET("overview", h.prot.Route(authz.AnyOf(authz.SourceEventParam("id"), authz.EventStatsRead), nil), h.overview)
		analytics.GET("overview/export.csv", h.prot.Route(authz.AnyOf(authz.SourceEventParam("id"), authz.EventExport).WithData(authz.EventStatsPeopleRead), nil), h.exportOverview)
		h.initTasks(router)
		h.initStands(router)
		h.initLabTelemetry(router)
		h.initUsage(router)
		h.initIntegrity(router)
		h.initReport(router)
		h.initParticipants(router)
		h.initProgress(router)
		h.initTeams(router)
	}
}

type accessResponse struct {
	// Sections: every analytics section and the event report.
	Sections bool `json:"Sections"`
	// Sensitive: wrong answer texts and the integrity section.
	Sensitive bool `json:"Sensitive"`
	// Export: the CSV exports and the report download.
	Export bool `json:"Export"`
	// Answers: the answer texts and the right answers of the tasks.
	Answers bool `json:"Answers"`
	// People: per-person rows of Usage (names, visits, VPN sessions).
	People bool `json:"People"`
}

// access godoc
// @Summary What the caller may see in this event's analytics (§7)
// @Tags event-analytics
// @Produce json
// @Param id path string true "event ID"
// @Success 200 {object} response.Response{data=accessResponse}
// @Router /events/{id}/manage/analytics/access [get]
func (h *Handler) access(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	claims, ok := rbac.CurrentUserSessionFromContext(ctx.Request.Context())
	if !ok {
		response.AbortWithUnauthenticated(ctx)
		return
	}
	access, err := h.useCase.EventAnalyticsAccess(ctx, eventID, claims)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, accessResponse{Sections: access.Sections, Sensitive: access.Sensitive, Answers: access.Answers, Export: access.Export, People: access.People})
}

func parseEventID(ctx *gin.Context) (uuid.UUID, bool) {
	id, err := uuid.FromString(ctx.Param("id"))
	if err != nil {
		response.AbortWithBadRequest(ctx, err)
		return uuid.Nil, false
	}
	return id, true
}

// parsePeriod reads the optional from/to query parameters (RFC 3339).
func parsePeriod(ctx *gin.Context) (from, to *time.Time, ok bool) {
	parse := func(name string) (*time.Time, bool) {
		value := ctx.Query(name)
		if value == "" {
			return nil, true
		}
		parsed, err := time.Parse(time.RFC3339, value)
		if err != nil {
			response.AbortWithBadRequest(ctx, err)
			return nil, false
		}
		return &parsed, true
	}
	if from, ok = parse("from"); !ok {
		return nil, nil, false
	}
	if to, ok = parse("to"); !ok {
		return nil, nil, false
	}
	return from, to, true
}
