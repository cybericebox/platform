package platformAnalytics

import (
	"context"
	"time"

	"github.com/gin-gonic/gin"

	"github.com/cybericebox/platform/backend/internal/authz"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	platformAnalyticsUseCase "github.com/cybericebox/platform/backend/internal/useCase/platformAnalytics"
)

// CatalogUseCase is the port of the catalog section.
type CatalogUseCase interface {
	GetCatalog(ctx context.Context, from, to *time.Time) (platformAnalyticsUseCase.CatalogView, error)
}

func (h *Handler) initCatalog(router *gin.RouterGroup) {
	analytics := router.Group("analytics", h.prot.Route(
		authz.AnyOf(authz.SourcePlatform, authz.AnalyticsRead),
		h.prot.RequirePermission(rbac.PermAnalyticsRead),
	))
	analytics.GET("catalog", h.catalog)
}

type (
	// catalogResponse: Modules and the waiting offers are as of now, the rest belongs to the period. Times and
	// seconds are null when there is nothing to measure.
	catalogResponse struct {
		Period    periodResponse           `json:"Period"`
		Modules   catalogModulesResponse   `json:"Modules"`
		Authors   catalogAuthorsResponse   `json:"Authors"`
		Proposals catalogProposalsResponse `json:"Proposals"`
	}

	catalogModulesResponse struct {
		Total     int64 `json:"Total"`
		Published int64 `json:"Published"`
		Draft     int64 `json:"Draft"`
		Archived  int64 `json:"Archived"`
		NeverUsed int64 `json:"NeverUsed"`
	}

	catalogAuthorsResponse struct {
		Active                int64 `json:"Active"`
		Publishing            int64 `json:"Publishing"`
		VersionsPublished     int64 `json:"VersionsPublished"`
		ModulesFirstPublished int64 `json:"ModulesFirstPublished"`
	}

	catalogProposalsResponse struct {
		Waiting               int64      `json:"Waiting"`
		OldestWaitingSince    *time.Time `json:"OldestWaitingSince"`
		MedianWaitingSeconds  *int64     `json:"MedianWaitingSeconds"`
		Offered               int64      `json:"Offered"`
		Accepted              int64      `json:"Accepted"`
		Returned              int64      `json:"Returned"`
		Declined              int64      `json:"Declined"`
		Withdrawn             int64      `json:"Withdrawn"`
		MedianDecisionSeconds *int64     `json:"MedianDecisionSeconds"`
	}
)

// catalog godoc
//
//	@Summary	Catalog summary: modules by state, authors and offers to all events (counts only)
//	@Tags		platform-analytics
//	@Produce	json
//	@Param		from	query		string	false	"RFC 3339; missing means all time"
//	@Param		to		query		string	false	"RFC 3339; missing means now"
//	@Success	200		{object}	catalogResponse
//	@Router		/analytics/catalog [get]
func (h *Handler) catalog(ctx *gin.Context) {
	from, to, ok := parsePeriod(ctx)
	if !ok {
		return
	}
	view, err := h.useCase.GetCatalog(ctx.Request.Context(), from, to)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, toCatalogResponse(view))
}

func toCatalogResponse(v platformAnalyticsUseCase.CatalogView) catalogResponse {
	s := v.Summary
	return catalogResponse{
		Period: periodResponse{From: v.Period.From, To: v.Period.To, All: v.Period.All},
		Modules: catalogModulesResponse{
			Total: s.Published + s.Draft + s.Archived, Published: s.Published, Draft: s.Draft, Archived: s.Archived,
			NeverUsed: s.NeverUsed,
		},
		Authors: catalogAuthorsResponse{
			Active: s.ActiveAuthors, Publishing: s.PublishingAuthors, VersionsPublished: s.VersionsPublished,
			ModulesFirstPublished: s.ModulesFirstPublish,
		},
		Proposals: catalogProposalsResponse{
			Waiting: s.Waiting, OldestWaitingSince: s.WaitingOldestAt, MedianWaitingSeconds: s.WaitingMedianSeconds,
			Offered: s.Offered, Accepted: s.Accepted, Returned: s.Returned, Declined: s.Declined, Withdrawn: s.Withdrawn,
			MedianDecisionSeconds: s.DecisionMedianSeconds,
		},
	}
}
