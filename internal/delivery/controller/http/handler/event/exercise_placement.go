package event

import (
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/backend/internal/delivery/controller/http/response"
	eventExerciseModel "github.com/cybericebox/backend/internal/model/eventExercise"
	eventUseCase "github.com/cybericebox/backend/internal/useCase/event"
)

// setEventExercisePlacementRequest is the whole place of a big task in the event (a missing key is the default).
type setEventExercisePlacementRequest struct {
	// SortOrder is the order among the big tasks (0..10000, lower first).
	SortOrder int32 `json:"SortOrder"`
	// OpenMode: 0 opens with its part (or the event), 1 at OpenAt, 2 by the button.
	OpenMode int16 `json:"OpenMode" enums:"0,1,2"`
	// OpenAt is required for OpenMode 1 and refused otherwise.
	OpenAt *time.Time `json:"OpenAt"`
	// CloseAt is optional and follows OpenAt when both are set.
	CloseAt *time.Time `json:"CloseAt"`
	// After lists the big tasks (attachment ids of this event) this one comes after; at most 20, no cycle.
	After []uuid.UUID `json:"After"`
}

// setEventExercisePlacement godoc
// @Summary Set the place of a big task: order, how it opens, when it closes and which big tasks it comes after
// @Description The data of the place only: nothing opens or closes by it yet. The tasks it comes after must be active attachments of this event and must not come after it, directly or through others (409).
// @Tags events
// @Accept json
// @Produce json
// @Param id path string true "event ID"
// @Param exerciseID path string true "event exercise attachment ID"
// @Param body body setEventExercisePlacementRequest true "placement"
// @Success 200 {object} response.Response{data=eventExerciseResponse}
// @Router /events/{id}/manage/exercises/{exerciseID}/placement [put]
func (h *Handler) setEventExercisePlacement(ctx *gin.Context) {
	eventID, exerciseID, _, ok := parseEventExerciseParams(ctx)
	if !ok {
		return
	}
	var req setEventExercisePlacementRequest
	if err := ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	view, err := h.useCase.SetEventExercisePlacement(ctx, eventID, exerciseID, eventUseCase.SetEventExercisePlacementInput{
		SortOrder: req.SortOrder, OpenMode: eventExerciseModel.OpenMode(req.OpenMode), OpenAt: req.OpenAt, CloseAt: req.CloseAt, After: req.After,
	})
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, toEventExerciseResponse(view))
}
