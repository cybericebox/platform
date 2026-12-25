package auth

import (
	"encoding/json"
	"errors"
	"net/http"

	"github.com/gin-gonic/gin"

	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	authModel "github.com/cybericebox/platform/backend/internal/model/auth"
	authUseCase "github.com/cybericebox/platform/backend/internal/useCase/auth"
)

// The mark of a sign-in waiting for its second step: HttpOnly, so only this browser can finish it, and sent to the
// auth routes only.
const (
	secondStepCookie     = "cib_second_step"
	secondStepCookiePath = "/api/auth"
	// secondStepPage is where a sign-in that came by redirect (Google) is sent for its second step.
	secondStepPage = "/sign-in/second-step/"
)

type (
	secondStepRequiredResponse struct {
		SecondStep bool `json:"SecondStep"`
	}
	secondStepStateResponse struct {
		TOTP    bool `json:"TOTP"`
		Passkey bool `json:"Passkey"`
	}
	secondStepCodeRequest struct {
		Code string `json:"Code" binding:"required,max=64"`
	}
	secondStepPasskeyRequest struct {
		CeremonyID string          `json:"CeremonyID" binding:"required"`
		Credential json.RawMessage `json:"Credential" binding:"required"`
	}
)

func setSecondStepCookie(ctx *gin.Context, mark string, maxAge int) {
	ctx.SetSameSite(http.SameSiteLaxMode)
	ctx.SetCookie(secondStepCookie, mark, maxAge, secondStepCookiePath, "", true, true)
}

func secondStepMark(ctx *gin.Context) string {
	value, _ := ctx.Cookie(secondStepCookie)
	return value
}

// awaitingSecondStep puts the mark into the browser when the first step ended without a session.
func awaitingSecondStep(ctx *gin.Context, err error) bool {
	var next *authUseCase.SecondStepRequired
	if !errors.As(err, &next) {
		return false
	}
	setSecondStepCookie(ctx, next.Mark, int(authUseCase.SecondStepTTL.Seconds()))
	return true
}

// secondStepAnswered answers a first step that needs the second one.
func secondStepAnswered(ctx *gin.Context, err error) bool {
	if !awaitingSecondStep(ctx, err) {
		return false
	}
	response.AbortWithData(ctx, secondStepRequiredResponse{SecondStep: true})
	return true
}

func (h *Handler) secondStepFinished(ctx *gin.Context, cookie, redirect string, err error) {
	if err != nil {
		if errors.Is(err, authModel.ErrAuthSecondStepExpired.Err()) {
			setSecondStepCookie(ctx, "", -1)
		}
		response.AbortWithError(ctx, err)
		return
	}
	setSecondStepCookie(ctx, "", -1)
	h.startSession(ctx, cookie)
	response.AbortWithData(ctx, gin.H{redirectURLKey: redirect})
}

// secondStepState godoc
// @Summary  What the second step of the sign-in waiting in this browser may be answered with
// @Tags     auth
// @Produce  json
// @Success  200  {object}  response.Response{data=secondStepStateResponse}
// @Failure  401  {object}  response.Response
// @Router   /auth/sign-in/second-step [get]
func (h *Handler) secondStepState(ctx *gin.Context) {
	methods, err := h.useCase.SecondStepState(ctx.Request.Context(), secondStepMark(ctx))
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, secondStepStateResponse{TOTP: methods.TOTP, Passkey: methods.Passkey})
}

// secondStepTOTP godoc
// @Summary  Finish the sign-in with a code of the authenticator app
// @Tags     auth
// @Accept   json
// @Produce  json
// @Param    body  body      secondStepCodeRequest  true  "code"
// @Success  200  {object}  response.Response{data=object}
// @Failure  401  {object}  response.Response
// @Failure  429  {object}  response.Response
// @Router   /auth/sign-in/second-step/totp [post]
func (h *Handler) secondStepTOTP(ctx *gin.Context) {
	var req secondStepCodeRequest
	if err := ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	cookie, redirect, err := h.useCase.SecondStepTOTP(ctx.Request.Context(), secondStepMark(ctx), req.Code, sessionMetadata(ctx))
	h.secondStepFinished(ctx, cookie, redirect, err)
}

// secondStepPasskeyBegin godoc
// @Summary  Start a passkey answer to the second step
// @Tags     auth
// @Produce  json
// @Success  200  {object}  response.Response{data=object}
// @Failure  401  {object}  response.Response
// @Router   /auth/sign-in/second-step/passkey/begin [post]
func (h *Handler) secondStepPasskeyBegin(ctx *gin.Context) {
	ceremony, err := h.useCase.BeginSecondStepPasskey(ctx.Request.Context(), secondStepMark(ctx))
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, toPasskeyCeremonyResponse(ceremony))
}

// secondStepPasskey godoc
// @Summary  Finish the sign-in with a passkey
// @Tags     auth
// @Accept   json
// @Produce  json
// @Param    body  body      secondStepPasskeyRequest  true  "ceremony and assertion"
// @Success  200  {object}  response.Response{data=object}
// @Failure  401  {object}  response.Response
// @Failure  429  {object}  response.Response
// @Router   /auth/sign-in/second-step/passkey [post]
func (h *Handler) secondStepPasskey(ctx *gin.Context) {
	var req secondStepPasskeyRequest
	if err := ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	cookie, redirect, err := h.useCase.SecondStepPasskey(ctx.Request.Context(), secondStepMark(ctx), req.CeremonyID, req.Credential, sessionMetadata(ctx))
	h.secondStepFinished(ctx, cookie, redirect, err)
}

// secondStepRecovery godoc
// @Summary  Finish the sign-in with a one-time recovery code when the second factor is lost
// @Tags     auth
// @Accept   json
// @Produce  json
// @Description  The session may then replace the factor and get new codes; the use is journaled and mailed to the owner.
// @Param    body  body      secondStepCodeRequest  true  "recovery code"
// @Success  200  {object}  response.Response{data=object}
// @Failure  401  {object}  response.Response
// @Failure  429  {object}  response.Response
// @Router   /auth/sign-in/second-step/recovery [post]
func (h *Handler) secondStepRecovery(ctx *gin.Context) {
	var req secondStepCodeRequest
	if err := ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	cookie, redirect, err := h.useCase.SecondStepRecovery(ctx.Request.Context(), secondStepMark(ctx), req.Code, sessionMetadata(ctx))
	h.secondStepFinished(ctx, cookie, redirect, err)
}
