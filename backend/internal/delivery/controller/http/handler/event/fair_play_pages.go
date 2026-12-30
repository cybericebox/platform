package event

import (
	"slices"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	utils "github.com/cybericebox/platform/backend/internal/delivery/controller/http/utils"
	eventUseCase "github.com/cybericebox/platform/backend/internal/useCase/event"
)

// fairPlayTableQuery reads the offset mode of a fair play list (`page` set): search, order, page and the repeated
// filter values, each one of allowed.
func fairPlayTableQuery(ctx *gin.Context, allowed map[string][]string) (eventUseCase.FairPlayTableQuery, bool) {
	var q eventUseCase.FairPlayTableQuery
	page, err := utils.GetOffsetPaginationParams(ctx)
	if err != nil {
		response.AbortWithBadRequest(ctx, err)
		return q, false
	}
	if q.Sort, err = tableSort(ctx); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return q, false
	}
	if q.Search, err = listSearch(ctx); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return q, false
	}
	values := map[string][]string{}
	for name, known := range allowed {
		for _, value := range ctx.QueryArray(name) {
			if value == "" {
				continue
			}
			if !slices.Contains(known, value) {
				response.AbortWithBadRequest(ctx)
				return q, false
			}
			values[name] = append(values[name], value)
		}
	}
	if raw := ctx.Query("teamId"); raw != "" {
		if q.TeamID, err = uuid.FromString(raw); err != nil {
			response.AbortWithBadRequest(ctx, err)
			return q, false
		}
	}
	q.Statuses, q.Rules, q.Kinds = values["status"], values["rule"], values["kind"]
	q.Page, q.PageSize = page.Page, page.PageSize
	return q, true
}
