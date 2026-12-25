package auth

import (
	"errors"
	"io"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
)

type accountResponse struct {
	ID             uuid.UUID `json:"ID"`
	FirstName      string    `json:"FirstName"`
	LastName       string    `json:"LastName"`
	Email          string    `json:"Email"`
	Picture        string    `json:"Picture"`
	EmailConfirmed bool      `json:"EmailConfirmed"`
	Role           rbac.Role `json:"Role"`
	Providers      []string  `json:"Providers"`
	HasPassword    bool      `json:"HasPassword"`
	CreatedAt      time.Time `json:"CreatedAt"`
}

type updateProfileRequest struct {
	FirstName string `json:"FirstName"`
	LastName  string `json:"LastName"`
}

type requestEmailChangeRequest struct {
	Email string `json:"Email"`
	// CurrentPassword re-authenticates the change (the stolen-session guard).
	CurrentPassword string `json:"CurrentPassword"`
}

type confirmEmailChangeRequest struct {
	Code string `json:"Code"`
}

type meResponse struct {
	ID          uuid.UUID         `json:"ID"`
	FirstName   string            `json:"FirstName"`
	LastName    string            `json:"LastName"`
	Email       string            `json:"Email"`
	Picture     string            `json:"Picture"`
	Role        rbac.Role         `json:"Role"`
	Permissions []rbac.Permission `json:"Permissions"`
	// Rights and Inactive are the rights held on everything: those that act and those that wait for a second factor.
	// Role and Permissions above are the old names of the screens that are not moved yet.
	Rights   []rights.Right `json:"Rights"`
	Inactive []rights.Right `json:"Inactive"`
	// EventOnly is the event the session is limited to (sign-in with an entry code). Such an answer carries no
	// address.
	EventOnly *uuid.UUID `json:"EventOnly,omitempty"`
	// ProfileUnfinished: with EventOnly, the account set-up is not finished ("finish your profile later").
	ProfileUnfinished bool `json:"ProfileUnfinished,omitempty"`
}

// getAccount godoc
// @Summary  Get the authenticated user's account details
// @Tags     auth
// @Produce  json
// @Success  200  {object}  response.Response{data=accountResponse}
// @Failure  401  {object}  response.Response
// @Router   /auth/account [get]
func (h *Handler) getAccount(ctx *gin.Context) {
	// RequirePermission(rbac.PermSelf) on this route guarantees userID is present.
	claims, _ := rbac.CurrentUserSessionFromContext(ctx.Request.Context())
	userID := claims.UserID
	acc, err := h.useCase.GetAccount(ctx.Request.Context(), userID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, accountResponse{
		ID:             acc.ID,
		FirstName:      acc.FirstName,
		LastName:       acc.LastName,
		Email:          acc.Email,
		Picture:        acc.Picture,
		EmailConfirmed: acc.EmailConfirmed,
		Role:           acc.Role,
		Providers:      acc.Providers,
		HasPassword:    acc.HasPassword,
		CreatedAt:      acc.CreatedAt,
	})
}

// getSelfProfile godoc
// @Summary  Get the authenticated user's public profile
// @Tags     auth
// @Produce  json
// @Success  200  {object}  response.Response
// @Failure  401  {object}  response.Response
// @Router   /auth/me [get]
func (h *Handler) getSelfProfile(ctx *gin.Context) {
	// RequirePermission(rbac.PermSelf) on this route guarantees userID is present.
	claims, _ := rbac.CurrentUserSessionFromContext(ctx.Request.Context())
	userID := claims.UserID
	p, err := h.useCase.GetSelfProfile(ctx.Request.Context(), userID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	out := meResponse{
		ID:          p.ID,
		FirstName:   p.FirstName,
		LastName:    p.LastName,
		Email:       p.Email,
		Picture:     p.Picture,
		Role:        p.Role,
		Permissions: p.Permissions,
		Rights:      []rights.Right{},
		Inactive:    []rights.Right{},
	}
	if checker, found := rights.From(ctx.Request.Context()); found && claims.EventID == uuid.Nil {
		held, err := checker.Access(ctx.Request.Context(), userID, rights.All())
		if err != nil {
			response.AbortWithError(ctx, err)
			return
		}
		out.Rights, out.Inactive = held.Active.List(), held.Inactive.List()
	}
	if claims.EventID != uuid.Nil {
		out.Email, out.EventOnly, out.ProfileUnfinished = "", &claims.EventID, claims.ProfileUnfinished
	}
	response.AbortWithData(ctx, out)
}

// updateProfile godoc
// @Summary  Update the authenticated user's profile (first name, last name)
// @Tags     auth
// @Accept   json
// @Produce  json
// @Param    body  body      updateProfileRequest  true  "profile fields"
// @Success  200
// @Failure  400  {object}  response.Response
// @Failure  401  {object}  response.Response
// @Router   /auth/account/profile [patch]
func (h *Handler) updateProfile(ctx *gin.Context) {
	// RequirePermission(rbac.PermSelf) on this route guarantees userID is present.
	claims, _ := rbac.CurrentUserSessionFromContext(ctx.Request.Context())
	userID := claims.UserID
	var req updateProfileRequest
	if err := ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	if err := h.useCase.UpdateAccountProfile(
		ctx.Request.Context(),
		userID,
		req.FirstName,
		req.LastName,
	); err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithSuccess(ctx)
}

// requestEmailChange godoc
// @Summary  Request an email address change (sends confirmation to the new address)
// @Description  Needs a confirmation of the session (POST /auth/step-up, 5 minutes), made with a passkey or the authenticator app when the account has one; else 401 STEP_UP_REQUIRED (53801). An account without a second factor may send its password instead.
// @Tags     auth
// @Accept   json
// @Produce  json
// @Param    body  body      requestEmailChangeRequest  true  "new email address"
// @Success  200
// @Failure  400  {object}  response.Response
// @Failure  401  {object}  response.Response
// @Router   /auth/account/email [post]
func (h *Handler) requestEmailChange(ctx *gin.Context) {
	// RequirePermission(rbac.PermSelf) on this route guarantees userID is present.
	claims, _ := rbac.CurrentUserSessionFromContext(ctx.Request.Context())
	userID := claims.UserID
	var req requestEmailChangeRequest
	if err := ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	if err := h.useCase.RequestEmailChange(ctx.Request.Context(), userID, req.Email, req.CurrentPassword); err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithSuccess(ctx)
}

// confirmEmailChange godoc
// @Summary  Confirm an email address change using the code sent to the new address
// @Tags     auth
// @Accept   json
// @Produce  json
// @Param    body  body      confirmEmailChangeRequest  true  "confirmation code"
// @Success  200
// @Failure  400  {object}  response.Response
// @Router   /auth/account/email/confirm [post]
func (h *Handler) confirmEmailChange(ctx *gin.Context) {
	var req confirmEmailChangeRequest
	if err := ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	if err := h.useCase.ConfirmEmailChange(ctx.Request.Context(), req.Code); err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithSuccess(ctx)
}

// reauthRequest is the optional password of an action of the account. A client confirms with a step-up instead;
// the password still confirms for an account without a second factor.
type reauthRequest struct {
	CurrentPassword string `json:"CurrentPassword"`
}

// bindReauth reads the optional re-authentication body of a DELETE (no body is an empty password).
func bindReauth(ctx *gin.Context) (reauthRequest, bool) {
	var req reauthRequest
	if err := ctx.ShouldBindJSON(&req); err != nil && !errors.Is(err, io.EOF) {
		response.AbortWithBadRequest(ctx, err)
		return reauthRequest{}, false
	}
	return req, true
}

// deleteAccount godoc
// @Summary  Delete (soft-delete) the authenticated user's account
// @Description  Needs a confirmation of the session (POST /auth/step-up, 5 minutes), made with a passkey or the authenticator app when the account has one; else 401 STEP_UP_REQUIRED (53801). An account without a second factor may send its password instead.
// @Tags     auth
// @Accept   json
// @Param    body  body  reauthRequest  false  "optional: the password of an account without a second factor"
// @Produce  json
// @Success  200
// @Failure  401  {object}  response.Response
// @Router   /auth/account [delete]
func (h *Handler) deleteAccount(ctx *gin.Context) {
	// RequirePermission(rbac.PermSelf) on this route guarantees userID is present.
	claims, _ := rbac.CurrentUserSessionFromContext(ctx.Request.Context())
	userID := claims.UserID
	req, ok := bindReauth(ctx)
	if !ok {
		return
	}
	if err := h.useCase.DeleteAccount(ctx.Request.Context(), userID, req.CurrentPassword); err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	clearLastEmail(ctx)        // the address of a deleted account is not remembered
	h.prot.DeAuthenticate(ctx) // clears cookies + returns success
}
