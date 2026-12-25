package eventself

import (
	"context"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/middleware"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	eventContentModel "github.com/cybericebox/platform/backend/internal/model/eventContent"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	eventUseCase "github.com/cybericebox/platform/backend/internal/useCase/event"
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
// @Param slug path string true "page slug, _landing for the landing"
// @Param at query string false "RFC 3339 moment, at most a few seconds ahead: the answer is held until then"
// @Success 200 {object} response.Response{data=publicEventPageResponse}
// @Router /events/{id}/content/pages/{slug} [get]
func (h *Handler) publicPage(ctx *gin.Context) {
	eventID, ok := eventIDFromPath(ctx)
	if !ok {
		return
	}
	page, err := h.readPublicPage(ctx, eventID, "")
	if err == nil {
		// The caller was checked above; nothing of the moment leaves before it: the page is read again after the wait.
		if at := ctx.Query("at"); at != "" {
			waited, alive := holdUntil(ctx, at, page.NextChangeAt)
			if !alive {
				return
			}
			if waited {
				page, err = h.readPublicPage(ctx, eventID, at)
			}
		}
	}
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

// MaxContentHold is the longest a page read is held for its moment: it stays inside the write timeout of the server.
const MaxContentHold = 8 * time.Second

// sharedReadLimit is the longest one read made for many guests may take.
const sharedReadLimit = 10 * time.Second

// holdMargin puts the read just past the moment, so the event clock has reached it.
const holdMargin = 20 * time.Millisecond

// holdFor is how long a read asked for the moment at waits; a moment passed, too far, unreadable or not the one the
// read changes at is not waited for.
func holdFor(at string, next *time.Time, now time.Time) (time.Duration, bool) {
	moment, err := time.Parse(time.RFC3339Nano, at)
	if err != nil || next == nil || !next.Equal(moment) {
		return 0, false
	}
	wait := moment.Sub(now)
	if wait <= 0 || wait > MaxContentHold {
		return 0, false
	}
	return wait + holdMargin, true
}

// holdUntil waits for the moment at when next, the moment this very read has a change at, is that one and close enough:
// any other request is answered at once, so nobody can park requests here. waited tells that the answer has to be read
// again, now; alive is false when the reader has gone meanwhile. A server that shuts down ends the wait at once.
func holdUntil(ctx *gin.Context, at string, next *time.Time) (waited, alive bool) {
	wait, held := holdFor(at, next, time.Now())
	if !held {
		return false, true
	}
	timer := time.NewTimer(wait)
	defer timer.Stop()
	select {
	case <-ctx.Request.Context().Done():
		ctx.Abort()
		return false, false
	case <-middleware.Stopping(ctx.Request.Context()):
	case <-timer.C:
	}
	return true, true
}

// readPublicPage reads a page for the caller. Guests are all answered alike, so many of them asking at one moment share
// one read; key tells the reads of different moments apart.
func (h *Handler) readPublicPage(ctx *gin.Context, eventID uuid.UUID, key string) (eventUseCase.PublicEventPageView, error) {
	access, slug := contentAccess(ctx), ctx.Param("slug")
	if access.UserID != nil {
		return h.useCase.GetPublicEventPage(ctx, eventID, slug, access)
	}
	// The read is shared, so it does not end with the reader who began it, only with its own limit.
	view, err, _ := h.pageReads.Do(eventID.String()+"|"+slug+"|"+key, func() (any, error) {
		shared, cancel := context.WithTimeout(context.WithoutCancel(ctx.Request.Context()), sharedReadLimit)
		defer cancel()
		return h.useCase.GetPublicEventPage(shared, eventID, slug, access)
	})
	if err != nil {
		return eventUseCase.PublicEventPageView{}, err
	}
	return view.(eventUseCase.PublicEventPageView), nil
}

// resultsBlock godoc
// @Summary Read the screen a results block of a visible page shows
// @Description The event identity, the published layout of the block's screen and the stages: what draws it. The results themselves are read with GET /events/{id}/results?page={slug}&block={blockID}. A page or a block the reader may not see is a plain not-found; the screen link is never part of the answer.
// @Tags events-self
// @Produce json
// @Param id path string true "event ID"
// @Param slug path string true "page slug"
// @Param blockID path string true "results block ID"
// @Param at query string false "NextChangeAt of an earlier answer: the read is held until that moment"
// @Success 200 {object} response.Response{data=liveScreenResponse}
// @Router /events/{id}/content/pages/{slug}/results/{blockID} [get]
func (h *Handler) resultsBlock(ctx *gin.Context) {
	eventID, ok := eventIDFromPath(ctx)
	if !ok {
		return
	}
	read := func() (eventUseCase.LiveScreenView, error) {
		return h.useCase.ResultsBlockScreen(ctx, eventID, eventUseCase.ResultsBlockRef{Slug: ctx.Param("slug"), BlockID: ctx.Param("blockID")}, resultsAccess(ctx, eventID))
	}
	view, err := read()
	if at := ctx.Query("at"); err == nil && at != "" {
		waited, alive := holdUntil(ctx, at, view.NextChangeAt)
		if !alive {
			return
		}
		if waited {
			view, err = read()
		}
	}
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
	if at := ctx.Query("at"); err == nil && at != "" {
		waited, alive := holdUntil(ctx, at, view.NextChangeAt)
		if !alive {
			return
		}
		if waited {
			view, err = h.useCase.ResultsPageScreen(ctx, eventID, resultsAccess(ctx, eventID))
		}
	}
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
