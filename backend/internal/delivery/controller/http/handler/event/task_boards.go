package event

import (
	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
)

type eventTaskBoardResponse struct {
	EventExerciseID uuid.UUID                `json:"EventExerciseID"`
	Challenges      []eventChallengeResponse `json:"Challenges"`
}

// listEventTaskBoards godoc
// @Summary The boards of all modules of the event in one read
// @Description The same answer as GET .../exercises/{exerciseID}/challenges, for every module that was not replaced by another, under the same right.
// @Tags events
// @Produce json
// @Param id path string true "event ID"
// @Success 200 {object} response.Response{data=[]eventTaskBoardResponse}
// @Router /events/{id}/manage/task-boards [get]
func (h *Handler) listEventTaskBoards(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	boards, err := h.useCase.ListEventTaskBoards(ctx, eventID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	out := make([]eventTaskBoardResponse, 0, len(boards))
	for _, board := range boards {
		challenges := make([]eventChallengeResponse, 0, len(board.Challenges))
		for _, item := range board.Challenges {
			challenges = append(challenges, toEventChallengeResponse(item))
		}
		out = append(out, eventTaskBoardResponse{EventExerciseID: board.EventExerciseID, Challenges: challenges})
	}
	response.AbortWithData(ctx, out)
}
