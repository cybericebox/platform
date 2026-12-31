package brain

import (
	"github.com/gin-gonic/gin"

	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/audit"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	assistantUseCase "github.com/cybericebox/platform/backend/internal/useCase/assistant"
)

func (r roleRequest) input() assistantUseCase.RoleInput {
	return assistantUseCase.RoleInput{Protocol: r.Protocol, BaseURL: r.BaseURL, AccessKey: r.AccessKey, Model: r.Model}
}

// SetBrainInferenceRole godoc
// @Summary  Give one role its model; the other roles are not touched
// @Tags     brain
// @Accept   json
// @Produce  json
// @Param    role  path      string       true  "a role the brain lists"
// @Param    body  body      roleRequest  true  "the role as it is to be and the revision it was made on"
// @Success  200   {object}  response.Response{data=inferenceResponse}
// @Failure  400   {object}  response.Response  "refused (Context.field, Context.reason, Context.role)"
// @Failure  409   {object}  response.Response  "changed by somebody else, or not supported"
// @Router   /brain/inference/roles/{role} [put]
func (h *Handler) setInferenceRole(ctx *gin.Context) {
	var req roleRequest
	if err := ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, errInferenceBody)
		return
	}
	role := ctx.Param("role")
	journal(ctx, req.input().Fields(role))
	v, err := h.useCase.SetInferenceRole(ctx, role, req.input(), req.Revision)
	h.inferenceAnswer(ctx, v, err)
}

// RemoveBrainInferenceRole godoc
// @Summary  Take the model and the server of one role away; its stored key is removed
// @Tags     brain
// @Produce  json
// @Param    role      path      string  true   "role"
// @Param    revision  query     string  false  "the revision the page shows"
// @Success  200       {object}  response.Response{data=inferenceResponse}
// @Failure  409       {object}  response.Response  "changed by somebody else, or not supported"
// @Router   /brain/inference/roles/{role} [delete]
func (h *Handler) removeInferenceRole(ctx *gin.Context) {
	role := ctx.Param("role")
	audit.SetTarget(ctx, "brain")
	journal(ctx, assistantUseCase.RoleInput{}.Fields(role))
	v, err := h.useCase.RemoveInferenceRole(ctx, role, ctx.Query("revision"))
	h.inferenceAnswer(ctx, v, err)
}

// CheckBrainInferenceRole godoc
// @Summary  Try the change of one role out without keeping it; may take a minute
// @Tags     brain
// @Accept   json
// @Produce  json
// @Param    role  path      string       true  "role"
// @Param    body  body      roleRequest  true  "the role to try"
// @Success  200   {object}  response.Response{data=inferenceCheckResponse}
// @Failure  400   {object}  response.Response  "refused (Context.field, Context.reason, Context.role)"
// @Router   /brain/inference/roles/{role}/check [post]
func (h *Handler) checkInferenceRole(ctx *gin.Context) {
	var req roleRequest
	if err := ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, errInferenceBody)
		return
	}
	audit.SetTarget(ctx, "brain")
	v, err := h.useCase.CheckInferenceRole(ctx, ctx.Param("role"), req.input())
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	answerCheck(ctx, v)
}
