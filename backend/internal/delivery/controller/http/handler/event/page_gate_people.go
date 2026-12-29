package event

import (
	"errors"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	utils "github.com/cybericebox/platform/backend/internal/delivery/controller/http/utils"
	dispatchModel "github.com/cybericebox/platform/backend/internal/model/notification/dispatch"
	eventUseCase "github.com/cybericebox/platform/backend/internal/useCase/event"
	"github.com/cybericebox/platform/backend/pkg/pagination"
)

type (
	pageGatePersonResponse struct {
		UserID uuid.UUID `json:"UserID"`
		Name   string    `json:"Name"`
		// Email is masked for a caller without the right to personal data.
		Email    string `json:"Email"`
		TeamName string `json:"TeamName"`
		// State: agreed, waiting or waived, at the current version of the page.
		State string     `json:"State"`
		At    *time.Time `json:"At"`
	}
	pageGatePeopleCountsResponse struct {
		Total   int64 `json:"Total"`
		Agreed  int64 `json:"Agreed"`
		Waiting int64 `json:"Waiting"`
		Waived  int64 `json:"Waived"`
	}
	pageGatePeopleResponse struct {
		pagination.CursorPage[pageGatePersonResponse]
		Counts pageGatePeopleCountsResponse `json:"Counts"`
	}
)

var errPageGateStateInvalid = errors.New("invalid state")

// listEventPageGatePeople godoc
// @Summary Who agreed with a page that blocks and who has not yet
// @Description Participants and applicants of the event (not pending invitations), newest first. Counts cover everybody whatever the filters; Total counts the rows matching them.
// @Tags events
// @Produce json
// @Param id path string true "event ID"
// @Param pageID path string true "page ID"
// @Param search query string false "name, team or email"
// @Param state query string false "agreed | waiting | waived"
// @Param cursor query string false "last user ID"
// @Param pageSize query int false "page size"
// @Success 200 {object} response.Response{data=pageGatePeopleResponse}
// @Router /events/{id}/manage/page-gates/{pageID}/people [get]
func (h *Handler) listEventPageGatePeople(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	pageID, ok := pageIDParam(ctx)
	if !ok {
		return
	}
	page, err := utils.GetCursorPaginationParams(ctx)
	if err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	search, err := listSearch(ctx)
	if err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	state := ctx.Query("state")
	switch state {
	case "", eventUseCase.PageGateAgreed, eventUseCase.PageGateWaiting, eventUseCase.PageGateWaived:
	default:
		response.AbortWithBadRequest(ctx, errPageGateStateInvalid)
		return
	}
	private, ok := h.seesPersonalData(ctx, eventID)
	if !ok {
		return
	}
	res, err := h.useCase.ListEventPageGatePeople(ctx, eventUseCase.PageGatePeopleFilter{EventID: eventID, PageID: pageID,
		State: state, Search: search, Cursor: page.Cursor, PageSize: page.PageSize, HideEmails: !private})
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	items := make([]pageGatePersonResponse, 0, len(res.Items))
	for _, p := range res.Items {
		item := pageGatePersonResponse{UserID: p.UserID, Name: p.Name, Email: p.Email, TeamName: p.TeamName, State: p.State, At: p.At}
		if !private {
			item.Email = dispatchModel.MaskEmail(item.Email)
		}
		items = append(items, item)
	}
	response.AbortWithData(ctx, pageGatePeopleResponse{
		CursorPage: pagination.NewCursorPage(items, res.HasMore, res.NextCursor, res.Total),
		Counts:     pageGatePeopleCountsResponse(res.Counts),
	})
}
