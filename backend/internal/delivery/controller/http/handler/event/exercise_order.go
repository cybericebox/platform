package event

import (
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	eventExerciseModel "github.com/cybericebox/platform/backend/internal/model/eventExercise"
	eventUseCase "github.com/cybericebox/platform/backend/internal/useCase/event"
)

// exerciseOrderVersion is the version of the order the listed exercises stand in.
func exerciseOrderVersion(items []eventUseCase.EventExerciseView) time.Time {
	all := make([]eventExerciseModel.EventExercise, len(items))
	for i, item := range items {
		all[i] = eventExerciseModel.EventExercise{ID: item.ID, Status: item.Status, SortOrder: item.SortOrder, CreatedAt: item.CreatedAt}
	}
	return eventExerciseModel.OrderVersion(eventExerciseModel.OrderedActive(all))
}

// setEventExerciseOrderRequest is the order of the big tasks: every attached one, once.
type setEventExerciseOrderRequest struct {
	// IDs are the active attachment ids of the event in their new order.
	IDs []uuid.UUID `json:"IDs" binding:"required,max=1000"`
}

// setEventExerciseOrder godoc
// @Summary Set the order of the big tasks of an event in one change
// @Description The ids must be exactly the active attachments of the event. A set that differs (a task was added or removed meanwhile) answers 409 (the event was modified), as does another version in If-Match; nothing is written then. The answer carries the new version in ETag.
// @Tags events
// @Accept json
// @Produce json
// @Param id path string true "event ID"
// @Param If-Match header string false "The version read: the ETag of the list of exercises. Another version answers 409 (the event was modified); without it only the set of ids is checked."
// @Param body body setEventExerciseOrderRequest true "order"
// @Success 200 {object} response.Response
// @Router /events/{id}/manage/exercises/order [put]
func (h *Handler) setEventExerciseOrder(ctx *gin.Context) {
	eventID, err := uuid.FromString(ctx.Param("id"))
	if err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	var req setEventExerciseOrderRequest
	if err = ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	version, err := h.useCase.SetEventExerciseOrder(ctx, eventID, req.IDs)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	setVersionHeader(ctx, version)
	response.AbortWithData(ctx, nil)
}
