package exercise

import (
	"github.com/gin-gonic/gin"

	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
)

type answerCheckRequest struct {
	Accept     []string `json:"Accept"`
	Pattern    string   `json:"Pattern"`
	IgnoreCase bool     `json:"IgnoreCase"`
	Trim       *bool    `json:"Trim"`
	Value      string   `json:"Value"`
}

type answerCheckResponse struct {
	Match bool `json:"Match"`
}

// answerCheck godoc
//
//	@Summary		Try an answer against accepted spellings and a pattern
//	@Description	Checks one typed answer against spellings and a pattern that are not saved yet, the same way an answer is judged. Saves nothing.
//	@Tags			exercises
//	@Accept			json
//	@Produce		json
//	@Param			body	body		answerCheckRequest	true	"spellings, pattern and the typed answer"
//	@Success		200		{object}	response.Response{data=answerCheckResponse}
//	@Failure		400		{object}	response.Response
//	@Router			/exercises/answer-check [post]
func (h *Handler) answerCheck(ctx *gin.Context) {
	var req answerCheckRequest
	if err := ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	match, err := exerciseModel.TryTextAnswer(exerciseModel.AnswerCheck{
		Accept: req.Accept, Pattern: req.Pattern, IgnoreCase: req.IgnoreCase, Trim: req.Trim,
	}, req.Value)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, answerCheckResponse{Match: match})
}
