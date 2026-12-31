// Package brain serves the connection of the platform to cyber-brain: the administrator connects, checks, reconnects and
// disconnects it at run time. The enrollment token is write-only and no answer carries a key or a certificate.
package brain

import (
	"context"
	"errors"
	"time"

	"github.com/gin-gonic/gin"

	"github.com/cybericebox/platform/backend/internal/authz"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/audit"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	assistantUseCase "github.com/cybericebox/platform/backend/internal/useCase/assistant"
)

var errInferenceBody = errors.New("invalid request body")

type (
	Handler struct {
		useCase IUseCase
		prot    IProtection
	}

	// IUseCase is this handler's narrow port into the useCase layer.
	IUseCase interface {
		BrainConnection(ctx context.Context, force bool) (assistantUseCase.ConnectionView, error)
		ConnectBrain(ctx context.Context, in assistantUseCase.ConnectInput) (assistantUseCase.ConnectionView, error)
		DisconnectBrain(ctx context.Context) error
		Usage(ctx context.Context, from, to *time.Time) (assistantUseCase.UsageView, error)
		BrainState(ctx context.Context) (assistantUseCase.ServerStateView, error)
		inferenceUseCase
	}

	// IProtection is the subset of the protection middleware this handler needs.
	IProtection interface {
		RequirePermission(required rbac.Permission) gin.HandlerFunc
		Route(decl authz.Decl, legacy gin.HandlerFunc) gin.HandlerFunc
	}

	connectionResponse struct {
		State         string     `json:"State" enums:"off,connected,unreachable"`
		Endpoint      string     `json:"Endpoint"`
		GRPCEndpoint  string     `json:"GRPCEndpoint"`
		Tenant        string     `json:"Tenant"`
		CertExpiresAt *time.Time `json:"CertExpiresAt"`
		ConnectedAt   *time.Time `json:"ConnectedAt"`
		CheckedAt     *time.Time `json:"CheckedAt"`
		Error         string     `json:"Error"`
	}

	connectRequest struct {
		Endpoint        string `json:"Endpoint"`
		GRPCEndpoint    string `json:"GRPCEndpoint"`
		EnrollmentToken string `json:"EnrollmentToken"`
		CAPEM           string `json:"CAPEM"`
	}
)

func New(useCase IUseCase, prot IProtection) *Handler {
	return &Handler{useCase: useCase, prot: prot}
}

// Init hangs this package's routes on the shared API router group.
func (h *Handler) Init(router *gin.RouterGroup) {
	api := router.Group("brain/connection")
	read := h.prot.Route(authz.AnyOf(authz.SourcePlatform, authz.CyberbrainSettingsRead), h.prot.RequirePermission(rbac.PermPlatformSettingsRead))
	write := h.prot.Route(authz.AnyOf(authz.SourcePlatform, authz.CyberbrainSettingsUpdate), h.prot.RequirePermission(rbac.PermPlatformSettingsWrite))
	api.GET("", read, h.get)
	api.POST("", write, h.connect)
	api.POST("check", write, h.check)
	api.DELETE("", write, h.disconnect)
	// The key in a request is never repeated: a body that does not parse is answered without its words.
	inference := router.Group("brain/inference")
	inference.GET("", read, h.getInference)
	inference.PUT("", write, h.setInference)
	inference.POST("check", write, h.checkInference)
	inference.DELETE("", write, h.resetInference)
	router.GET("brain/usage", read, h.usage)
	router.GET("brain/state", read, h.state)
	// One role at a time: the others cannot be touched by it.
	inference.PUT("roles/:role", write, h.setInferenceRole)
	inference.DELETE("roles/:role", write, h.removeInferenceRole)
	inference.POST("roles/:role/check", write, h.checkInferenceRole)
}

func (h *Handler) answer(ctx *gin.Context, v assistantUseCase.ConnectionView, err error) {
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, connectionResponse(v))
}

// GetBrainConnection godoc
// @Summary  The connection to cyber-brain, checked at most a minute ago
// @Tags     brain
// @Produce  json
// @Success  200  {object}  response.Response{data=connectionResponse}
// @Router   /brain/connection [get]
func (h *Handler) get(ctx *gin.Context) {
	v, err := h.useCase.BrainConnection(ctx, false)
	h.answer(ctx, v, err)
}

// ConnectBrain godoc
// @Summary  Connect or reconnect cyber-brain with a one-time enrollment token; the old connection stays on failure
// @Tags     brain
// @Accept   json
// @Produce  json
// @Param    body  body      connectRequest  true  "Endpoint host:port, GRPCEndpoint host:port or empty (the same address), EnrollmentToken, CAPEM optional"
// @Success  200   {object}  response.Response{data=connectionResponse}
// @Failure  400   {object}  response.Response  "bad endpoint, token refused, bad CA (Context.field)"
// @Failure  409   {object}  response.Response  "PLATFORM_SECRETS_KEY is not configured"
// @Failure  503   {object}  response.Response  "cyber-brain is unreachable (Context.field)"
// @Router   /brain/connection [post]
func (h *Handler) connect(ctx *gin.Context) {
	var req connectRequest
	if err := ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	audit.SetTarget(ctx, "brain")
	v, err := h.useCase.ConnectBrain(ctx, assistantUseCase.ConnectInput(req))
	h.answer(ctx, v, err)
}

// CheckBrainConnection godoc
// @Summary  Check the connection to cyber-brain now
// @Tags     brain
// @Produce  json
// @Success  200  {object}  response.Response{data=connectionResponse}
// @Router   /brain/connection/check [post]
func (h *Handler) check(ctx *gin.Context) {
	audit.SetTarget(ctx, "brain")
	v, err := h.useCase.BrainConnection(ctx, true)
	h.answer(ctx, v, err)
}

// DisconnectBrain godoc
// @Summary  Forget the connection to cyber-brain: its key and certificate are deleted
// @Tags     brain
// @Produce  json
// @Success  200  {object}  response.Response
// @Router   /brain/connection [delete]
func (h *Handler) disconnect(ctx *gin.Context) {
	audit.SetTarget(ctx, "brain")
	if err := h.useCase.DisconnectBrain(ctx); err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithSuccess(ctx)
}
