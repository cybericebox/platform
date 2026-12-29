package event

import (
	"errors"

	"github.com/gin-gonic/gin"

	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	eventTeamModel "github.com/cybericebox/platform/backend/internal/model/eventTeam"
)

// @Summary Get event team fields
// @Tags events
// @Produce json
// @Param id path string true "event ID"
// @Success 200 {object} response.Response{data=participantFormResponse}
// @Router /events/{id}/manage/team-fields [get]
func (h *Handler) getTeamFields(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	fields, err := h.useCase.GetTeamFields(ctx, eventID)
	// An event without team fields is the ordinary case, not an error.
	if errors.Is(err, eventTeamModel.ErrEventTeamNotFound.Err()) {
		response.AbortWithData(ctx, nil)
		return
	}
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	setVersionHeader(ctx, fields.UpdatedAt)
	response.AbortWithData(ctx, toParticipantFormResponse(fields))
}

// @Summary Configure event team fields
// @Tags events
// @Accept json
// @Param id path string true "event ID"
// @Param body body configureParticipantFormRequest true "team fields"
// @Success 200 {object} response.Response{data=participantFormResponse}
// @Param If-Match header string false "The version read: the ETag of the matching read. Another version answers 409 (the event was modified); without it nothing is checked."
// @Router /events/{id}/manage/team-fields [put]
func (h *Handler) configureTeamFields(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	var req configureParticipantFormRequest
	if err := ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	fields, err := h.useCase.ConfigureTeamFields(ctx, eventID, req.toInput())
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	setVersionHeader(ctx, fields.UpdatedAt)
	response.AbortWithData(ctx, toParticipantFormResponse(fields))
}
