package eventself

import (
	"net/url"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/authz"
	"github.com/cybericebox/platform/backend/internal/config"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
)

// WithOpening mounts the route that tells the people of an event when its site opens; hosts reads the event tag of
// the calling site. Without it the route is not mounted.
func (h *Handler) WithOpening(hosts config.HostsConfig) *Handler {
	h.openingHosts = &hosts
	return h
}

func (h *Handler) initOpening(router *gin.RouterGroup) {
	if h.openingHosts == nil {
		return
	}
	// No tenant in front: before its date the event is not a site yet. The use case decides who is told.
	opening := router.Group("events/self/opening", h.prot.RequirePermission(rbac.PermSelf), h.requireEventSite)
	opening.GET("", h.prot.Route(authz.OwnData(), nil), h.opening)
}

const openingTagKey = "eventself.openingTag"

// requireEventSite lets in only a request made by an event site and keeps its tag for the handler.
func (h *Handler) requireEventSite(ctx *gin.Context) {
	parsed, err := url.Parse(ctx.GetHeader("Origin"))
	if err != nil {
		response.AbortWithNotFound(ctx)
		return
	}
	tag, ok := h.openingHosts.EventTag(strings.ToLower(parsed.Hostname()))
	if !ok {
		response.AbortWithNotFound(ctx)
		return
	}
	ctx.Set(openingTagKey, tag)
}

type eventOpeningResponse struct {
	EventID       uuid.UUID `json:"EventID"`
	AvailableFrom time.Time `json:"AvailableFrom"`
	CreatedAt     time.Time `json:"CreatedAt"`
	CanChangeDate bool      `json:"CanChangeDate"`
}

// opening godoc
// @Summary When the site of the event opens, for a person with a role in it
// @Tags events-self
// @Produce json
// @Success 200 {object} response.Response{data=eventOpeningResponse}
// @Failure 404 {object} response.Response
// @Router /events/self/opening [get]
func (h *Handler) opening(ctx *gin.Context) {
	claims, ok := rbac.CurrentUserSessionFromContext(ctx.Request.Context())
	if !ok {
		response.AbortWithNotFound(ctx)
		return
	}
	v, err := h.useCase.GetEventOpening(ctx.Request.Context(), ctx.GetString(openingTagKey), claims.UserID, time.Now())
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, eventOpeningResponse{EventID: v.EventID, AvailableFrom: v.AvailableFrom, CreatedAt: v.CreatedAt, CanChangeDate: v.CanChangeDate})
}
