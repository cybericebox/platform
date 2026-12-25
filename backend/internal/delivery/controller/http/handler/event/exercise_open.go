package event

import (
	"time"

	"github.com/gin-gonic/gin"

	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
)

type openEventExerciseResponse struct {
	// OpenedAt is the moment of the press by the clock of the database; a second press returns the same moment.
	OpenedAt *time.Time `json:"OpenedAt" extensions:"x-nullable"`
}

// openEventExercise godoc
// @Summary Press the button of a big task
// @Description Opens a big task that opens by the button, for its teams, once, by the clock of the database; a second press returns the same moment and writes nothing. Works only while the event and the part of the task run. Nothing takes it back.
// @Tags events
// @Produce json
// @Param id path string true "event ID"
// @Param exerciseID path string true "event exercise attachment ID"
// @Success 200 {object} response.Response{data=openEventExerciseResponse}
// @Router /events/{id}/manage/exercises/{exerciseID}/open [post]
func (h *Handler) openEventExercise(ctx *gin.Context) {
	eventID, exerciseID, userID, ok := parseEventExerciseParams(ctx)
	if !ok {
		return
	}
	view, err := h.useCase.OpenEventExercise(ctx, eventID, exerciseID, userID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, openEventExerciseResponse{OpenedAt: view.OpenedAt})
}
