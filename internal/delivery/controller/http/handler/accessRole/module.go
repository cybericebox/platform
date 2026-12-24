package accessRole

import (
	"encoding/json"
	"errors"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"
	"github.com/rs/zerolog/log"

	"github.com/cybericebox/backend/internal/delivery/controller/http/response"
	"github.com/cybericebox/backend/internal/model"
	accessUseCase "github.com/cybericebox/backend/internal/useCase/access"
	appErr "github.com/cybericebox/backend/pkg/err"
)

type grantPatchRequest struct {
	Role string `json:"Role"`
	// ExpiresAt: absent leaves the end, null removes it.
	ExpiresAt json.RawMessage `json:"ExpiresAt" swaggertype:"string"`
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
	in := accessUseCase.GrantPatch{Role: req.Role, SetExpiry: len(req.ExpiresAt) > 0}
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

type bulkGrantRequest struct {
	IDs         []uuid.UUID `json:"IDs" binding:"required,min=1,max=200"`
	SubjectType string      `json:"SubjectType" binding:"required,oneof=user group"`
	SubjectID   uuid.UUID   `json:"SubjectID" binding:"required_without=Email"`
	Email       string      `json:"Email"`
	Role        string      `json:"Role" binding:"required"`
	ExpiresAt   *time.Time  `json:"ExpiresAt"`
}

type bulkGrantResponse struct {
	ID   uuid.UUID `json:"ID"`
	OK   bool      `json:"OK"`
	Code int       `json:"Code"`
}

// grantOnModules godoc
// @Summary  Give one role to a person or a group on several modules
// @Tags     access
// @Accept   json
// @Produce  json
// @Param    body  body  bulkGrantRequest  true  "modules (1..200), who, which role, until when"
// @Success  200  {object}  response.Response{data=[]bulkGrantResponse}
// @Failure  400  {object}  response.Response
// @Router   /exercises/bulk/grants [post]
func (h *Handler) grantOnModules(c *gin.Context) {
	var req bulkGrantRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(c, err)
		return
	}
	results, err := h.useCase.GrantOnModules(c.Request.Context(), req.IDs, accessUseCase.GrantInput{SubjectType: req.SubjectType,
		SubjectID: req.SubjectID, Email: req.Email, Role: req.Role, ExpiresAt: req.ExpiresAt})
	if err != nil {
		response.AbortWithError(c, err)
		return
	}
	out := make([]bulkGrantResponse, len(results))
	for i, r := range results {
		out[i] = bulkGrantResponse{ID: r.ModuleID, OK: r.Err == nil}
		if r.Err != nil {
			out[i].Code = failureCode(c, r)
		}
	}
	response.AbortWithData(c, out)
}

// failureCode is the code a refused module is reported with, as its own route would answer it.
func failureCode(c *gin.Context, r accessUseCase.ModuleGrantResult) int {
	var typed appErr.Error
	if !errors.As(r.Err, &typed) {
		log.Error().Err(r.Err).Str("url", c.Request.URL.Path).Str("module", r.ModuleID.String()).Msg("Bulk grant failed")
		return model.ErrPlatform.Err().StatusCode().FullCode()
	}
	code := typed.UnwrapNotInternalError().StatusCode()
	if code.IsInternal() {
		log.Error().Err(r.Err).Str("url", c.Request.URL.Path).Str("module", r.ModuleID.String()).Msg("Bulk grant failed")
	}
	return code.FullCode()
}

type moduleOwnerRequest struct {
	Email string `json:"Email" binding:"required"`
}

// setModuleAuthor godoc
// @Summary  Name the author of a catalog module: the author hands it over; full access only for a module left without one
// @Tags     access
// @Accept   json
// @Produce  json
// @Param    id    path  string              true  "module"
// @Param    body  body  moduleOwnerRequest  true  "exact address of the account"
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
	if err := h.useCase.SetModuleAuthor(c.Request.Context(), id, req.Email); err != nil {
		response.AbortWithError(c, err)
		return
	}
	response.AbortWithSuccess(c)
}
