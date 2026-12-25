package event

import (
	"time"

	"github.com/gin-gonic/gin"

	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
)

type signInCodeSetting struct {
	Enabled bool `json:"Enabled"`
}

type updateSignInCodeRequest struct {
	Enabled *bool `json:"Enabled" binding:"required"`
}

type signInCodeResponse struct {
	// Code is shown once, as two groups of four.
	Code      string    `json:"Code"`
	ExpiresAt time.Time `json:"ExpiresAt"`
}

// getSignInCodeSetting godoc
// @Summary  Read whether participants of the event may sign in with an entry code
// @Tags     events
// @Produce  json
// @Param    id  path  string  true  "event ID"
// @Success  200  {object}  response.Response{data=signInCodeSetting}
// @Router   /events/{id}/manage/sign-in-code [get]
func (h *Handler) getSignInCodeSetting(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	enabled, err := h.useCase.SignInCodeEnabled(ctx.Request.Context(), eventID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, signInCodeSetting{Enabled: enabled})
}

// updateSignInCodeSetting godoc
// @Summary  Switch the sign-in by entry code of the event on or off
// @Description Off deletes the live codes and ends every session they opened.
// @Tags     events
// @Accept   json
// @Produce  json
// @Param    id    path  string                   true  "event ID"
// @Param    body  body  updateSignInCodeRequest  true  "switch"
// @Success  200  {object}  response.Response
// @Router   /events/{id}/manage/sign-in-code [put]
func (h *Handler) updateSignInCodeSetting(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	var req updateSignInCodeRequest
	if err := ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	if err := h.useCase.SetSignInCodeEnabled(ctx.Request.Context(), eventID, *req.Enabled); err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithSuccess(ctx)
}

// issueSignInCode godoc
// @Summary  Issue an entry code for a participant or invited person
// @Description The code works once, for 15 minutes, and replaces the one before. Staff and platform roles get none.
// @Tags     events
// @Produce  json
// @Param    id      path  string  true  "event ID"
// @Param    userID  path  string  true  "user ID"
// @Success  200  {object}  response.Response{data=signInCodeResponse}
// @Failure  409  {object}  response.Response
// @Router   /events/{id}/manage/participants/{userID}/sign-in-code [post]
func (h *Handler) issueSignInCode(ctx *gin.Context) {
	claims, ok := rbac.CurrentUserSessionFromContext(ctx.Request.Context())
	if !ok {
		response.AbortWithUnauthenticated(ctx)
		return
	}
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	userID, ok := parseUserID(ctx)
	if !ok {
		return
	}
	issued, err := h.useCase.IssueSignInCode(ctx.Request.Context(), eventID, userID, claims.UserID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	ctx.Header("Cache-Control", "private, no-store")
	response.AbortWithData(ctx, signInCodeResponse{Code: issued.Code, ExpiresAt: issued.ExpiresAt})
}
