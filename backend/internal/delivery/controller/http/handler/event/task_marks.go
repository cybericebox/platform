package event

import (
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	eventChallengeModel "github.com/cybericebox/platform/backend/internal/model/eventChallenge"
)

type wrongTaskMarkRequest struct {
	Comment string `json:"Comment"`
}

type wrongTaskMarkResponse struct {
	ChallengeID uuid.UUID `json:"ChallengeID"`
	Comment     string    `json:"Comment"`
	MarkedAt    time.Time `json:"MarkedAt"`
}

func toWrongTaskMarkResponse(m eventChallengeModel.WrongMark) wrongTaskMarkResponse {
	return wrongTaskMarkResponse{ChallengeID: m.ChallengeID, Comment: m.Comment, MarkedAt: m.MarkedAt}
}

// listWrongTaskMarks godoc
// @Summary The tasks of the event marked as wrong
// @Tags events
// @Produce json
// @Param id path string true "event ID"
// @Success 200 {object} response.Response{data=[]wrongTaskMarkResponse}
// @Router /events/{id}/manage/task-marks [get]
func (h *Handler) listWrongTaskMarks(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	marks, err := h.useCase.ListWrongTaskMarks(ctx, eventID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	out := make([]wrongTaskMarkResponse, 0, len(marks))
	for _, mark := range marks {
		out = append(out, toWrongTaskMarkResponse(mark))
	}
	response.AbortWithData(ctx, out)
}

// markTaskWrong godoc
// @Summary Mark a task of the event as wrong (changes nothing for participants)
// @Tags events
// @Accept json
// @Produce json
// @Param id path string true "event ID"
// @Param exerciseID path string true "event exercise attachment ID"
// @Param challengeID path string true "event challenge ID"
// @Param body body wrongTaskMarkRequest true "what is wrong"
// @Success 200 {object} response.Response{data=wrongTaskMarkResponse}
// @Router /events/{id}/manage/exercises/{exerciseID}/challenges/{challengeID}/wrong-mark [put]
func (h *Handler) markTaskWrong(ctx *gin.Context) {
	eventID, exerciseID, _, ok := parseEventExerciseParams(ctx)
	if !ok {
		return
	}
	challengeID, err := uuid.FromString(ctx.Param("challengeID"))
	if err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	var req wrongTaskMarkRequest
	if err = ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	mark, err := h.useCase.MarkTaskWrong(ctx, eventID, exerciseID, challengeID, req.Comment)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, toWrongTaskMarkResponse(mark))
}

// unmarkTaskWrong godoc
// @Summary Take the mark "wrong task" off
// @Tags events
// @Produce json
// @Param id path string true "event ID"
// @Param exerciseID path string true "event exercise attachment ID"
// @Param challengeID path string true "event challenge ID"
// @Success 200 {object} response.Response
// @Router /events/{id}/manage/exercises/{exerciseID}/challenges/{challengeID}/wrong-mark [delete]
func (h *Handler) unmarkTaskWrong(ctx *gin.Context) {
	eventID, _, _, ok := parseEventExerciseParams(ctx)
	if !ok {
		return
	}
	challengeID, err := uuid.FromString(ctx.Param("challengeID"))
	if err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	if err = h.useCase.UnmarkTaskWrong(ctx, eventID, challengeID); err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithSuccess(ctx)
}
