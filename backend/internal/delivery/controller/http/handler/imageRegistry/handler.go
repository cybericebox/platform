// Package imageRegistry shows the platform image registry to Platform panel: where the images are and whether the keys
// work. The registry is set by the environment of the server: no request changes it and no response carries a key.
package imageRegistry

import (
	"context"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/authz"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	imageRegistryUseCase "github.com/cybericebox/platform/backend/internal/useCase/imageRegistry"
)

type (
	Handler struct {
		useCase IUseCase
		prot    IProtection
	}

	// IUseCase is this handler's narrow port into the useCase layer.
	IUseCase interface {
		GetImageRegistrySettings(ctx context.Context) (imageRegistryUseCase.SettingsView, error)
		CheckPlatformRegistry(ctx context.Context) (imageRegistryUseCase.SettingsView, error)

		// Image availability of an event's tasks (Event panel).
		EventImagesAvailability(ctx context.Context, eventID uuid.UUID) ([]imageRegistryUseCase.EventExerciseImages, error)
	}

	// IProtection is the subset of the protection middleware this handler needs.
	IProtection interface {
		RequirePermission(required rbac.Permission) gin.HandlerFunc
		Route(decl authz.Decl, legacy gin.HandlerFunc) gin.HandlerFunc
	}
)

// settingsResponse is the registry as the panel sees it: never a key, only whether there is a separate one for reading.
type settingsResponse struct {
	// Configured is false when the server has no registry; the rest is then empty.
	Configured bool   `json:"Configured"`
	Provider   string `json:"Provider"`
	Repository string `json:"Repository"`
	PullKeySet bool   `json:"PullKeySet"`
	// PushCheck and PullCheck are the last results of the check of the write and the read key (PullCheck is empty
	// without a read key).
	PushCheck checkResponse `json:"PushCheck"`
	PullCheck checkResponse `json:"PullCheck"`
}

// checkResponse is the last check result of a key: reason codes and times, never the key. State is "ok",
// "broken" or "" (never checked); Failure is why the last attempt gave no verdict ("" when it did).
type checkResponse struct {
	State       string     `json:"State"`
	CheckedAt   *time.Time `json:"CheckedAt"`
	Reason      string     `json:"Reason"`
	AttemptedAt *time.Time `json:"AttemptedAt"`
	Failure     string     `json:"Failure"`
}

func toCheckResponse(v imageRegistryUseCase.CheckView) checkResponse {
	return checkResponse{State: v.State, CheckedAt: v.CheckedAt, Reason: v.Reason, AttemptedAt: v.AttemptedAt, Failure: v.Failure}
}

func toResponse(v imageRegistryUseCase.SettingsView) settingsResponse {
	return settingsResponse{
		Configured: v.Configured, Provider: v.Provider, Repository: v.Repository, PullKeySet: v.PullKeySet,
		PushCheck: toCheckResponse(v.PushCheck), PullCheck: toCheckResponse(v.PullCheck),
	}
}

func New(useCase IUseCase, prot IProtection) *Handler {
	return &Handler{useCase: useCase, prot: prot}
}

// Init hangs this package's routes on the shared API router group.
func (h *Handler) Init(router *gin.RouterGroup) {
	api := router.Group("settings/image-registry")
	{
		api.GET("", h.prot.Route(authz.AnyOf(authz.SourcePlatform, authz.PlatformSettingsRead), h.prot.RequirePermission(rbac.PermPlatformSettingsRead)), h.getSettings)
		api.POST("check", h.prot.Route(authz.AnyOf(authz.SourcePlatform, authz.PlatformSettingsUpdate), h.prot.RequirePermission(rbac.PermPlatformSettingsWrite)), h.checkNow)
	}
	h.initEventImages(router)
}

// GetImageRegistrySettings godoc
// @Summary  Show the platform image registry and the last check of its keys (never a key)
// @Tags     settings
// @Produce  json
// @Success  200  {object}  response.Response{data=settingsResponse}
// @Router   /settings/image-registry [get]
func (h *Handler) getSettings(ctx *gin.Context) {
	v, err := h.useCase.GetImageRegistrySettings(ctx)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, toResponse(v))
}

// CheckImageRegistryNow godoc
// @Summary  Check the keys of the platform registry now (authentication only) and return the results
// @Tags     settings
// @Produce  json
// @Success  200  {object}  response.Response{data=settingsResponse}
// @Failure  409  {object}  response.Response  "the registry is not configured"
// @Router   /settings/image-registry/check [post]
func (h *Handler) checkNow(ctx *gin.Context) {
	v, err := h.useCase.CheckPlatformRegistry(ctx)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, toResponse(v))
}
