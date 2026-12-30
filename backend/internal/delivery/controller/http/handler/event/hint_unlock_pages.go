package event

import (
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	eventUseCase "github.com/cybericebox/platform/backend/internal/useCase/event"
	"github.com/cybericebox/platform/backend/pkg/pagination"
)

// writeHintUnlocksPage answers one page of the hint unlocks: filtered, sorted and continued on the server.
func (h *Handler) writeHintUnlocksPage(ctx *gin.Context, eventID uuid.UUID) {
	q := eventUseCase.HintUnlockQuery{SortBy: ctx.Query("sortBy"), Cursor: ctx.Query("cursor"), Search: strings.TrimSpace(ctx.Query("q"))}
	// The filters have the names of the attempts log.
	filter, err := solutionAttemptsFilter(ctx, eventID)
	if err != nil || utf8.RuneCountInString(q.Search) > journalMaxSearch {
		response.AbortWithBadRequest(ctx)
		return
	}
	q.TeamID, q.ParticipantID, q.ChallengeID, q.From, q.To = filter.TeamID, filter.ParticipantID, filter.ChallengeID, filter.FromAt, filter.ToAt
	switch ctx.Query("sortDir") {
	case "", "desc":
	case "asc":
		q.Ascending = true
	default:
		response.AbortWithBadRequest(ctx)
		return
	}
	if raw := ctx.Query("pageSize"); raw != "" {
		if q.PageSize, err = strconv.Atoi(raw); err != nil || q.PageSize < 1 || q.PageSize > pagination.MaxPageSize {
			response.AbortWithBadRequest(ctx)
			return
		}
	}
	items, next, total, err := h.useCase.ListHintUnlocksPage(ctx, eventID, q)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	out := make([]hintUnlockResponse, 0, len(items))
	for _, item := range items {
		out = append(out, toHintUnlockResponse(item))
	}
	response.AbortWithData(ctx, pagination.NewSortedPage(out, next, total))
}
