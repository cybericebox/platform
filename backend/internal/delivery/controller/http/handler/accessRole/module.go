package accessRole

import (
	"encoding/json"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/audit"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	utils "github.com/cybericebox/platform/backend/internal/delivery/controller/http/utils"
	accessUseCase "github.com/cybericebox/platform/backend/internal/useCase/access"
)

type grantPatchRequest struct {
	Role string `json:"Role"`
	// ExpiresAt: absent leaves the end, null removes it.
	ExpiresAt json.RawMessage `json:"ExpiresAt" swaggertype:"string"`
	// MayShare adds or takes «May give access» beside «Editor»; absent leaves it (the author alone).
	MayShare *bool `json:"MayShare"`
}

// updateModuleGrant godoc
// @Summary  Change the role or the end of a grant on a module (its author)
// @Tags     access
// @Accept   json
// @Produce  json
// @Param    id       path  string             true  "module"
// @Param    grantID  path  string             true  "grant"
// @Param    body     body  grantPatchRequest  true  "Role and/or ExpiresAt (null: no end)"
// @Success  200  {object}  response.Response{data=createdResponse}
// @Failure  403  {object}  response.Response
// @Router   /exercises/{id}/grants/{grantID} [patch]
func (h *Handler) updateModuleGrant(c *gin.Context) {
	moduleID, ok := param(c, "id")
	if !ok {
		return
	}
	grantID, ok := param(c, "grantID")
	if !ok {
		return
	}
	var req grantPatchRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(c, err)
		return
	}
	in := accessUseCase.GrantPatch{Role: req.Role, SetExpiry: len(req.ExpiresAt) > 0, MayShare: req.MayShare}
	if in.SetExpiry {
		var end *time.Time
		if err := json.Unmarshal(req.ExpiresAt, &end); err != nil {
			response.AbortWithBadRequest(c, err)
			return
		}
		in.ExpiresAt = end
	}
	id, err := h.useCase.UpdateModuleGrant(c.Request.Context(), moduleID, grantID, in)
	if err != nil {
		response.AbortWithError(c, err)
		return
	}
	response.AbortWithData(c, createdResponse{ID: id})
}

type moduleOwnerRequest struct {
	// Email (the exact address of the account) or UserID (the account chosen from the search), exactly one.
	Email  string    `json:"Email"`
	UserID uuid.UUID `json:"UserID"`
}

// setModuleAuthor godoc
// @Summary  Name the author of a catalog module: the author hands it over; full access only for a module left without one
// @Tags     access
// @Accept   json
// @Produce  json
// @Param    id    path  string              true  "module"
// @Param    body  body  moduleOwnerRequest  true  "exact address of the account, or its id"
// @Success  200  {object}  response.Response
// @Failure  403  {object}  response.Response
// @Router   /exercises/{id}/owner [put]
func (h *Handler) setModuleAuthor(c *gin.Context) {
	id, ok := param(c, "id")
	if !ok {
		return
	}
	var req moduleOwnerRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(c, err)
		return
	}
	if err := utils.OnePerson(req.Email, req.UserID); err != nil {
		response.AbortWithBadRequest(c, err)
		return
	}
	if err := h.useCase.SetModuleAuthor(c.Request.Context(), id, req.Email, req.UserID); err != nil {
		response.AbortWithError(c, err)
		return
	}
	if !req.UserID.IsNil() {
		audit.AddCreated(c, "user", req.UserID.String())
	}
	response.AbortWithSuccess(c)
}
