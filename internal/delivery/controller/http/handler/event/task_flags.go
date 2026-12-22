package event

import (
	"github.com/gin-gonic/gin"

	"github.com/cybericebox/backend/internal/delivery/controller/http/response"
	eventUseCase "github.com/cybericebox/backend/internal/useCase/event"
)

type hiddenTasksResponse struct {
	// Total is every task of the event; Hidden the ones participants will not see that no schedule explains.
	Total  int `json:"Total"`
	Hidden int `json:"Hidden"`
	// Intended: the organisers declared exactly this hidden set intended.
	Intended bool `json:"Intended"`
	Finished bool `json:"Finished"`
}

type hintsSwitchResponse struct {
	// Enabled of the WithHints tasks show their hints.
	WithHints int `json:"WithHints"`
	Enabled   int `json:"Enabled"`
}

type setHintsRequest struct {
	Enabled *bool `json:"Enabled" binding:"required"`
}

func toHiddenTasksResponse(v eventUseCase.HiddenTasksView) hiddenTasksResponse {
	return hiddenTasksResponse{Total: v.Total, Hidden: v.Hidden, Intended: v.Intended, Finished: v.Finished}
}

// getHiddenTasks godoc
// @Summary Count the tasks participants will not see
// @Tags events
// @Produce json
// @Param id path string true "event ID"
// @Success 200 {object} response.Response{data=hiddenTasksResponse}
// @Router /events/{id}/manage/hidden-tasks [get]
func (h *Handler) getHiddenTasks(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	view, err := h.useCase.GetHiddenTasks(ctx, eventID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, toHiddenTasksResponse(view))
}

// showHiddenTasks godoc
// @Summary Show every hidden task the strip counts, in one operation
// @Tags events
// @Produce json
// @Param id path string true "event ID"
// @Success 200 {object} response.Response{data=hiddenTasksResponse}
// @Router /events/{id}/manage/hidden-tasks/show [put]
func (h *Handler) showHiddenTasks(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	view, err := h.useCase.ShowHiddenTasks(ctx, eventID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, toHiddenTasksResponse(view))
}

// intendHiddenTasks godoc
// @Summary Declare the hidden tasks intended: no strip and no notices until the hidden set changes
// @Tags events
// @Produce json
// @Param id path string true "event ID"
// @Success 200 {object} response.Response{data=hiddenTasksResponse}
// @Router /events/{id}/manage/hidden-tasks/intended [put]
func (h *Handler) intendHiddenTasks(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	view, err := h.useCase.IntendHiddenTasks(ctx, eventID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, toHiddenTasksResponse(view))
}

// getEventHints godoc
// @Summary State of the one switch of hints
// @Tags events
// @Produce json
// @Param id path string true "event ID"
// @Success 200 {object} response.Response{data=hintsSwitchResponse}
// @Router /events/{id}/manage/hints [get]
func (h *Handler) getEventHints(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	view, err := h.useCase.GetEventHints(ctx, eventID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, hintsSwitchResponse{WithHints: view.WithHints, Enabled: view.Enabled})
}

// setEventHints godoc
// @Summary Switch the hints of every task that has them
// @Tags events
// @Accept json
// @Produce json
// @Param id path string true "event ID"
// @Param body body setHintsRequest true "on or off"
// @Success 200 {object} response.Response{data=hintsSwitchResponse}
// @Router /events/{id}/manage/hints [put]
func (h *Handler) setEventHints(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	var req setHintsRequest
	if err := ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	view, err := h.useCase.SetEventHints(ctx, eventID, *req.Enabled)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, hintsSwitchResponse{WithHints: view.WithHints, Enabled: view.Enabled})
}
