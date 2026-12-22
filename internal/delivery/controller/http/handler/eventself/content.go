package eventself

import (
	"time"

	"github.com/gin-gonic/gin"

	"github.com/cybericebox/backend/internal/delivery/controller/http/response"
	eventContentModel "github.com/cybericebox/backend/internal/model/eventContent"
	"github.com/cybericebox/backend/internal/model/rbac"
	eventUseCase "github.com/cybericebox/backend/internal/useCase/event"
)

// publicReadFreshFor is how long a browser reuses an anonymous answer of a public read before it asks again.
const publicReadFreshFor = 30 * time.Second

// anonymousFreshFor is publicReadFreshFor for a caller with no session, and 0 (always revalidate) for a
// signed-in one, whose answer may differ (staff see more).
func anonymousFreshFor(ctx *gin.Context) time.Duration {
	if _, signedIn := rbac.CurrentUserSessionFromContext(ctx.Request.Context()); signedIn {
		return 0
	}
	return publicReadFreshFor
}

func contentAccess(ctx *gin.Context) eventUseCase.ContentAccess {
	access := eventUseCase.ContentAccess{Role: rbac.RolePublic}
	if claims, found := rbac.CurrentUserSessionFromContext(ctx.Request.Context()); found {
		access.UserID, access.Role = &claims.UserID, claims.Role
	}
	return access
}

func (h *Handler) visiblePages(ctx *gin.Context) {
	eventID, ok := eventIDFromPath(ctx)
	if !ok {
		return
	}
	pages, err := h.useCase.ListNavigationPages(ctx, eventID, contentAccess(ctx))
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithETagData(ctx, pages, anonymousFreshFor(ctx))
}

// publicPage godoc
// @Summary Read one visible static event page
// @Tags events-self
// @Produce json
// @Param id path string true "event ID"
// @Param slug path string true "page slug"
// @Success 200 {object} response.Response{data=publicEventPageResponse}
// @Router /events/{id}/content/pages/{slug} [get]
func (h *Handler) publicPage(ctx *gin.Context) {
	eventID, ok := eventIDFromPath(ctx)
	if !ok {
		return
	}
	page, err := h.useCase.GetPublicEventPage(ctx, eventID, ctx.Param("slug"), contentAccess(ctx))
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	// The answer carries a personal field (AwaitsConfirmation): a signed-in caller's answer is never shared, and a shared
	// cache must not hand a guest's answer to a signed-in person.
	ctx.Writer.Header().Add("Vary", "Cookie, Authorization")
	if page.Page.Visibility != eventContentModel.PageVisibilityPublic || contentAccess(ctx).UserID != nil {
		ctx.Header("Cache-Control", "private, no-store")
	}
	response.AbortWithData(ctx, toPublicEventPageResponse(page))
}

// resultsBlock godoc
// @Summary Read the screen a results block of a visible page shows
// @Description The event identity, the published layout of the block's screen and the stages: what draws it. The results themselves are read with GET /events/{id}/results?page={slug}&block={blockID}. A page or a block the reader may not see is a plain not-found; the screen link is never part of the answer.
// @Tags events-self
// @Produce json
// @Param id path string true "event ID"
// @Param slug path string true "page slug"
// @Param blockID path string true "results block ID"
// @Success 200 {object} response.Response{data=liveScreenResponse}
// @Router /events/{id}/content/pages/{slug}/results/{blockID} [get]
func (h *Handler) resultsBlock(ctx *gin.Context) {
	eventID, ok := eventIDFromPath(ctx)
	if !ok {
		return
	}
	view, err := h.useCase.ResultsBlockScreen(ctx, eventID, eventUseCase.ResultsBlockRef{Slug: ctx.Param("slug"), BlockID: ctx.Param("blockID")}, resultsAccess(ctx, eventID))
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	out, err := toLiveScreenResponse(view)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	ctx.Header("Cache-Control", "private, no-store")
	response.AbortWithData(ctx, out)
}

// resultsScreen godoc
// @Summary The built-in results page of the event
// @Description The event identity and the layout the built-in page draws (table and, per settings, chart); the numbers come from GET /events/{id}/results without a block. 404 while the event has its own published page with a results block; the results settings decide who reads it.
// @Tags events-self
// @Produce json
// @Param id path string true "event ID"
// @Success 200 {object} response.Response{data=liveScreenResponse}
// @Router /events/{id}/results/screen [get]
func (h *Handler) resultsScreen(ctx *gin.Context) {
	eventID, ok := eventIDFromPath(ctx)
	if !ok {
		return
	}
	view, err := h.useCase.ResultsPageScreen(ctx, eventID, resultsAccess(ctx, eventID))
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	out, err := toLiveScreenResponse(view)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	ctx.Header("Cache-Control", "private, no-store")
	response.AbortWithData(ctx, out)
}
