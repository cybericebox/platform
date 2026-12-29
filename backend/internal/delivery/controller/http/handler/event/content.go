package event

import (
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	eventContentModel "github.com/cybericebox/platform/backend/internal/model/eventContent"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	eventUseCase "github.com/cybericebox/platform/backend/internal/useCase/event"
)

type eventContentResponse struct {
	Landing      eventContentModel.Document   `json:"Landing"`
	LandingDraft *eventContentModel.Document  `json:"LandingDraft"`
	Live         eventContentModel.LiveLayout `json:"Live"`
	Variables    map[string]any               `json:"Variables"`
}

type updateLandingContentRequest struct {
	Document eventContentModel.Document `json:"Document"`
}

type updateLiveLayoutRequest struct {
	Layout eventContentModel.LiveLayout `json:"Layout"`
}

// Swagger's parser does not traverse this event-content model package. These
// two types describe its JSON envelope without weakening the handler DTOs.
type eventContentSwaggerResponse struct {
	Landing      any            `json:"Landing"`
	LandingDraft any            `json:"LandingDraft"`
	Live         any            `json:"Live"`
	Variables    map[string]any `json:"Variables"`
}

type updateLandingContentSwaggerRequest struct {
	Document any `json:"Document"`
}

type updateLiveLayoutSwaggerRequest struct {
	Layout any `json:"Layout"`
}

// eventPageRequest is a page draft. NavigationAfter is the navbar placement
// applied on publish: "first" | "challenges" | "results" | page ID | "".
type eventPageRequest struct {
	Slug            string                           `json:"Slug"`
	Title           string                           `json:"Title"`
	Document        eventContentModel.Document       `json:"Document"`
	Visibility      eventContentModel.PageVisibility `json:"Visibility"`
	Navigation      eventContentModel.PageNavigation `json:"Navigation"`
	NavigationAfter string                           `json:"NavigationAfter"`
}

func (r eventPageRequest) toInput() eventUseCase.EventPageInput {
	return eventUseCase.EventPageInput{
		Slug:            r.Slug,
		Title:           r.Title,
		Document:        r.Document,
		Visibility:      r.Visibility,
		Navigation:      r.Navigation,
		NavigationAfter: r.NavigationAfter,
	}
}

// The Swagger parser cannot traverse eventContent.Document. These envelopes
// keep the published JSON shape accurate while handlers retain typed DTOs.
type eventPageSwaggerRequest struct {
	Slug            string `json:"Slug"`
	Title           string `json:"Title"`
	Document        any    `json:"Document"`
	Visibility      int32  `json:"Visibility"`
	Navigation      int32  `json:"Navigation"`
	NavigationAfter string `json:"NavigationAfter"`
}

type eventPageSwaggerResponse struct {
	ID              uuid.UUID  `json:"ID"`
	Slug            string     `json:"Slug"`
	Title           string     `json:"Title"`
	Document        any        `json:"Document"`
	Visibility      int32      `json:"Visibility"`
	Navigation      int32      `json:"Navigation"`
	NavigationOrder int32      `json:"NavigationOrder"`
	Draft           any        `json:"Draft"`
	PublishedAt     *time.Time `json:"PublishedAt"`
	CreatedAt       time.Time  `json:"CreatedAt"`
	UpdatedAt       time.Time  `json:"UpdatedAt"`
	// Gate is what the page blocks until it is confirmed; null when it blocks nothing (the organizer's list only).
	Gate *pageGateResponse `json:"Gate"`
}

// getContent godoc
// @Summary Read event landing and live content settings
// @Tags events
// @Produce json
// @Param id path string true "event ID"
// @Success 200 {object} response.Response{data=eventContentSwaggerResponse}
// @Router /events/{id}/manage/content [get]
func (h *Handler) getContent(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	content, err := h.useCase.GetEventContent(ctx, eventID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	setVersionHeader(ctx, eventContentModel.DocumentVersion(eventContentModel.EditorDocument(content.Landing, content.LandingDraft)))
	response.AbortWithData(ctx, toEventContentResponse(content))
}

// getContentVariables returns the variable names, formats and minimum page
// audiences supported by this event's saved visibility policy.
func (h *Handler) getContentVariables(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	config, err := h.useCase.GetEventConfig(ctx, eventID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, eventUseCase.ContentVariableCatalog(config.ScoreboardVisibility))
}

// saveLandingDraft godoc
// @Summary Save the event landing block document as a draft
// @Description The draft is not public until it is published.
// @Tags events
// @Accept json
// @Produce json
// @Param id path string true "event ID"
// @Param body body updateLandingContentSwaggerRequest true "landing document"
// @Success 204
// @Param If-Match header string false "The version read: the ETag of the matching read. Another version answers 409 (the event was modified); without it nothing is checked."
// @Router /events/{id}/manage/content/landing [put]
func (h *Handler) saveLandingDraft(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	var request updateLandingContentRequest
	if err := ctx.ShouldBindJSON(&request); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	if err := h.useCase.SaveLandingDraft(ctx, eventID, request.Document); err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	setVersionHeader(ctx, eventContentModel.DocumentVersion(request.Document))
	ctx.Status(http.StatusNoContent)
}

// publishLanding godoc
// @Summary Publish the event landing draft
// @Tags events
// @Param id path string true "event ID"
// @Success 204
// @Param If-Match header string false "The version read: the ETag of the matching read. Another version answers 409 (the event was modified); without it nothing is checked."
// @Router /events/{id}/manage/content/landing/publish [post]
func (h *Handler) publishLanding(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	if err := h.useCase.PublishLanding(ctx, eventID); err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	ctx.Status(http.StatusNoContent)
}

// unpublishLanding godoc
// @Summary Stop showing the event landing to guests
// @Description The published document becomes the draft (a pending draft stays) and the published one is empty. A repeat changes nothing.
// @Tags events
// @Param id path string true "event ID"
// @Success 200 {object} response.Response
// @Router /events/{id}/manage/content/landing/publish [delete]
func (h *Handler) unpublishLanding(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	if err := h.useCase.UnpublishLanding(ctx, eventID); err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithSuccess(ctx)
}

// discardLandingDraft godoc
// @Summary Discard the unpublished event landing draft
// @Tags events
// @Param id path string true "event ID"
// @Success 204
// @Router /events/{id}/manage/content/landing/draft [delete]
func (h *Handler) discardLandingDraft(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	if err := h.useCase.DiscardLandingDraft(ctx, eventID); err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	ctx.Status(http.StatusNoContent)
}

// saveLiveLayoutDraft godoc
// @Summary Save the live-screen layout draft of the event's first screen
// @Description The single-screen route: the same as PUT content/live/screens/{screenID}/draft for the first screen.
// @Tags events
// @Accept json
// @Produce json
// @Param id path string true "event ID"
// @Param body body updateLiveLayoutSwaggerRequest true "live layout"
// @Success 204
// @Router /events/{id}/manage/content/live [put]
func (h *Handler) saveLiveLayoutDraft(ctx *gin.Context) {
	h.saveLiveDraft(ctx, uuid.Nil)
}

func (h *Handler) saveLiveDraft(ctx *gin.Context, screenID uuid.UUID) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	var request updateLiveLayoutRequest
	if err := ctx.ShouldBindJSON(&request); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	if err := h.useCase.SaveLiveLayoutDraft(ctx, eventID, screenID, request.Layout); err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	ctx.Status(204)
}

// getLiveLayoutEditor godoc
// @Summary Read published and draft live-screen layouts of a screen
// @Description Without ?screen the event's first screen (the single-screen route). The moderator /live page reads the screen it shows with ?screen.
// @Tags events
// @Produce json
// @Param id path string true "event ID"
// @Param screen query string false "screen ID (default: the first screen)"
// @Success 200 {object} response.Response{data=liveScreenEditorSwaggerResponse}
// @Router /events/{id}/manage/content/live [get]
func (h *Handler) getLiveLayoutEditor(ctx *gin.Context) {
	screenID, ok := parseScreenQuery(ctx)
	if !ok {
		return
	}
	h.serveLiveScreenEditor(ctx, screenID)
}

type liveLayoutVersionResponse struct {
	Version int64 `json:"Version"`
	// ScreenID is the screen the version belongs to.
	ScreenID uuid.UUID `json:"ScreenID"`
}

// getLiveLayoutVersion godoc
// @Summary Read the published live-screen layout version of a screen
// @Description A light check for open live screens: reload the layout only when the version changes. Without ?screen the event's first screen.
// @Tags events
// @Produce json
// @Param id path string true "event ID"
// @Param screen query string false "screen ID (default: the first screen)"
// @Success 200 {object} response.Response{data=liveLayoutVersionResponse}
// @Router /events/{id}/manage/content/live/version [get]
func (h *Handler) getLiveLayoutVersion(ctx *gin.Context) {
	screenID, ok := parseScreenQuery(ctx)
	if !ok {
		return
	}
	h.serveLiveScreenVersion(ctx, screenID)
}

func (h *Handler) serveLiveScreenVersion(ctx *gin.Context, screenID uuid.UUID) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	view, err := h.useCase.GetLiveScreenEditor(ctx, eventID, screenID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, liveLayoutVersionResponse{Version: view.Published.Version, ScreenID: view.ID})
}

// publishLiveLayout godoc
// @Summary Publish the live-screen layout draft of the event's first screen
// @Description The single-screen route: the same as POST content/live/screens/{screenID}/publish for the first screen.
// @Tags events
// @Produce json
// @Param id path string true "event ID"
// @Success 200 {object} response.Response
// @Router /events/{id}/manage/content/live/publish [post]
func (h *Handler) publishLiveLayout(ctx *gin.Context) {
	h.publishLive(ctx, uuid.Nil)
}

func (h *Handler) publishLive(ctx *gin.Context, screenID uuid.UUID) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	layout, err := h.useCase.PublishLiveLayout(ctx, eventID, screenID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, layout)
}

func toEventContentResponse(value eventUseCase.EventContentView) eventContentResponse {
	return eventContentResponse{Landing: value.Landing, LandingDraft: value.LandingDraft, Live: value.Live, Variables: value.Variables}
}

// listEventPages godoc
// @Summary List configurable static event pages
// @Tags events
// @Produce json
// @Param id path string true "event ID"
// @Success 200 {object} response.Response{data=[]eventPageSwaggerResponse}
// @Router /events/{id}/manage/pages [get]
func (h *Handler) listEventPages(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	pages, err := h.useCase.ListManagedEventPages(ctx, eventID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, pages)
}

// createEventPage godoc
// @Summary Create an unpublished static event page (draft)
// @Tags events
// @Accept json
// @Produce json
// @Param id path string true "event ID"
// @Param body body eventPageSwaggerRequest true "page configuration"
// @Success 200 {object} response.Response{data=eventPageSwaggerResponse}
// @Router /events/{id}/manage/pages [post]
func (h *Handler) createEventPage(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	var req eventPageRequest
	if err := ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	page, err := h.useCase.CreateEventPage(ctx, eventID, req.toInput())
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, page)
}

// getEventPage godoc
// @Summary Read a configurable static event page by slug
// @Tags events
// @Produce json
// @Param id path string true "event ID"
// @Param slug path string true "page slug"
// @Success 200 {object} response.Response{data=eventPageSwaggerResponse}
// @Router /events/{id}/manage/pages/{slug} [get]
func (h *Handler) getEventPage(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	page, err := h.useCase.GetEventPage(ctx, eventID, ctx.Param("slug"))
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	setVersionHeader(ctx, page.UpdatedAt)
	response.AbortWithData(ctx, page)
}

func pageIDParam(ctx *gin.Context) (uuid.UUID, bool) {
	pageID, err := uuid.FromString(ctx.Param("pageID"))
	if err != nil {
		response.AbortWithBadRequest(ctx, err)
		return uuid.Nil, false
	}
	return pageID, true
}

// saveEventPageDraft godoc
// @Summary Save a static event page draft
// @Description The draft (content, settings and navbar placement) is not public until it is published.
// @Tags events
// @Accept json
// @Produce json
// @Param id path string true "event ID"
// @Param pageID path string true "page ID"
// @Param body body eventPageSwaggerRequest true "page draft"
// @Success 200 {object} response.Response{data=eventPageSwaggerResponse}
// @Param If-Match header string false "The version of the page read: the ETag of the matching read. Another version answers 409 (the event was modified); without it nothing is checked."
// @Router /events/{id}/manage/pages/{pageID} [put]
func (h *Handler) saveEventPageDraft(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	pageID, ok := pageIDParam(ctx)
	if !ok {
		return
	}
	var req eventPageRequest
	if err := ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	page, err := h.useCase.SaveEventPageDraft(ctx, eventID, pageID, req.toInput())
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	setVersionHeader(ctx, page.UpdatedAt)
	response.AbortWithData(ctx, page)
}

// publishEventPage godoc
// @Summary Publish a static event page draft
// @Description Content, settings and the navbar order become public in one statement.
// @Tags events
// @Produce json
// @Param id path string true "event ID"
// @Param pageID path string true "page ID"
// @Success 200 {object} response.Response{data=eventPageSwaggerResponse}
// @Param If-Match header string false "The version of the page read: the ETag of the matching read. Another version answers 409 (the event was modified); without it nothing is checked."
// @Router /events/{id}/manage/pages/{pageID}/publish [post]
func (h *Handler) publishEventPage(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	pageID, ok := pageIDParam(ctx)
	if !ok {
		return
	}
	page, err := h.useCase.PublishEventPage(ctx, eventID, pageID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	setVersionHeader(ctx, page.UpdatedAt)
	response.AbortWithData(ctx, page)
}

type pageGateRequest struct {
	// Blocks names what the page holds back until it is confirmed: challenge.view (the tasks with everything in them),
	// team.join_or_create, team.manage. An empty list switches the gate off.
	Blocks []string `json:"Blocks"`
	// Reconfirm asks everybody to confirm again (a new text of the rules); without it the confirmed stay confirmed.
	Reconfirm bool `json:"Reconfirm"`
	// AgreeText is the text of the button of agreement, one line of up to 40 characters. Absent: unchanged; "": the default.
	AgreeText *string `json:"AgreeText"`
	// AgreeAlign is where the button stands: left, center or right. Absent: unchanged; "": left.
	AgreeAlign *string `json:"AgreeAlign"`
	// AgreedText is the text of the button once agreed, one line of up to 40 characters. Absent: unchanged; "": the default.
	AgreedText *string `json:"AgreedText"`
}

type pageGateResponse struct {
	Blocks     []string   `json:"Blocks"`
	Version    int32      `json:"Version"`
	AgreeText  string     `json:"AgreeText"`
	AgreeAlign string     `json:"AgreeAlign"`
	AgreedText string     `json:"AgreedText"`
	UpdatedBy  *uuid.UUID `json:"UpdatedBy"`
	UpdatedAt  time.Time  `json:"UpdatedAt"`
	// Total counts the people the page asks (participants and applicants).
	Total     int64 `json:"Total"`
	Confirmed int64 `json:"Confirmed"`
	Waived    int64 `json:"Waived"`
}

func toPageGateResponse(v eventUseCase.PageGateView) pageGateResponse {
	return pageGateResponse{Blocks: v.Blocks, Version: v.Version, AgreeText: v.AgreeText, AgreeAlign: v.AgreeAlign, AgreedText: v.AgreedText, UpdatedBy: v.UpdatedBy, UpdatedAt: v.UpdatedAt, Total: v.Total, Confirmed: v.Confirmed, Waived: v.Waived}
}

type waivePageRequest struct {
	UserID uuid.UUID `json:"UserID"`
	// Reason is kept with the waiver: who waived, when and why.
	Reason string `json:"Reason"`
}

// getEventPageGate godoc
// @Summary Read what a page blocks until it is confirmed
// @Tags events
// @Produce json
// @Param id path string true "event ID"
// @Param pageID path string true "page ID"
// @Success 200 {object} response.Response{data=pageGateResponse}
// @Router /events/{id}/manage/page-gates/{pageID} [get]
func (h *Handler) getEventPageGate(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	pageID, ok := pageIDParam(ctx)
	if !ok {
		return
	}
	gate, err := h.useCase.GetEventPageGate(ctx, eventID, pageID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, toPageGateResponse(gate))
}

// setEventPageGate godoc
// @Summary Set what a page blocks until a person confirms it
// @Description It holds at once and is not part of the page draft. People confirm for themselves; an organizer can only waive.
// @Tags events
// @Accept json
// @Produce json
// @Param id path string true "event ID"
// @Param pageID path string true "page ID"
// @Param body body pageGateRequest true "what the page blocks"
// @Success 200 {object} response.Response{data=pageGateResponse}
// @Router /events/{id}/manage/page-gates/{pageID} [put]
func (h *Handler) setEventPageGate(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	pageID, ok := pageIDParam(ctx)
	if !ok {
		return
	}
	claims, ok := rbac.CurrentUserSessionFromContext(ctx.Request.Context())
	if !ok {
		response.AbortWithUnauthenticated(ctx)
		return
	}
	var req pageGateRequest
	if err := ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	gate, err := h.useCase.SetEventPageGate(ctx, eventID, pageID, req.Blocks, req.Reconfirm, req.AgreeText, req.AgreeAlign, req.AgreedText, claims.UserID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, toPageGateResponse(gate))
}

// waiveEventPage godoc
// @Summary Waive the confirmation of a page for one person
// @Description Nobody confirms for another person; the organizer releases them instead, with a reason that is kept with who and when.
// @Tags events
// @Accept json
// @Produce json
// @Param id path string true "event ID"
// @Param pageID path string true "page ID"
// @Param body body waivePageRequest true "the person and the reason"
// @Success 200 {object} response.Response
// @Router /events/{id}/manage/page-gates/{pageID}/waive [post]
func (h *Handler) waiveEventPage(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	pageID, ok := pageIDParam(ctx)
	if !ok {
		return
	}
	claims, ok := rbac.CurrentUserSessionFromContext(ctx.Request.Context())
	if !ok {
		response.AbortWithUnauthenticated(ctx)
		return
	}
	var req waivePageRequest
	if err := ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	if err := h.useCase.WaiveEventPage(ctx, eventID, pageID, req.UserID, claims.UserID, req.Reason); err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithSuccess(ctx)
}

// discardEventPageDraft godoc
// @Summary Discard unpublished changes of a published static event page
// @Tags events
// @Param id path string true "event ID"
// @Param pageID path string true "page ID"
// @Success 204
// @Router /events/{id}/manage/pages/{pageID}/draft [delete]
func (h *Handler) discardEventPageDraft(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	pageID, ok := pageIDParam(ctx)
	if !ok {
		return
	}
	if err := h.useCase.DiscardEventPageDraft(ctx, eventID, pageID); err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	ctx.Status(http.StatusNoContent)
}

// deleteEventPage godoc
// @Summary Delete a configurable static event page
// @Tags events
// @Produce json
// @Param id path string true "event ID"
// @Param pageID path string true "page ID"
// @Success 204
// @Router /events/{id}/manage/pages/{pageID} [delete]
func (h *Handler) deleteEventPage(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	pageID, err := uuid.FromString(ctx.Param("pageID"))
	if err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	if err = h.useCase.DeleteEventPage(ctx, eventID, pageID); err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	ctx.Status(204)
}
