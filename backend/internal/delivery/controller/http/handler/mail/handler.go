// Package mail is the HTTP layer of the W7 mail settings: the platform SMTP
// providers (admin Settings → Mail) and the Event mail section (sender, Reply-To,
// optional Event SMTP, delivery journal). Both levels share one model:
// sender + Reply-To + SMTP (the platform has a prioritized list of providers,
// an Event at most one server).
package mail

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/authz"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/audit"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/handler/notification/stats"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/middleware"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	mailModel "github.com/cybericebox/platform/backend/internal/model/mail"
	dispatchModel "github.com/cybericebox/platform/backend/internal/model/notification/dispatch"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	mailUseCase "github.com/cybericebox/platform/backend/internal/useCase/mail"
)

type (
	Handler struct {
		useCase IUseCase
		prot    IProtection
	}

	IProtection interface {
		RequirePermission(required rbac.Permission) gin.HandlerFunc
		Route(decl authz.Decl, legacy gin.HandlerFunc) gin.HandlerFunc
	}

	IUseCase interface {
		GetPlatformMailSettings(ctx context.Context) (mailUseCase.PlatformSettingsView, error)
		UpdatePlatformIdentity(ctx context.Context, in mailModel.Identity, sendingDomain string, by uuid.UUID) (mailUseCase.PlatformSettingsView, error)
		UpdatePlatformFooter(ctx context.Context, content json.RawMessage, by uuid.UUID) (mailUseCase.PlatformSettingsView, error)
		PreviewPlatformFooter(ctx context.Context, content json.RawMessage) (mailUseCase.FooterPreview, error)
		CreatePlatformProvider(ctx context.Context, in mailModel.ProviderInput, by uuid.UUID) (mailUseCase.PlatformSettingsView, error)
		UpdatePlatformProvider(ctx context.Context, id uuid.UUID, in mailModel.ProviderInput, by uuid.UUID) (mailUseCase.PlatformSettingsView, error)
		SetPlatformProviderEnabled(ctx context.Context, id uuid.UUID, enabled bool, by uuid.UUID) (mailUseCase.PlatformSettingsView, error)
		DeletePlatformProvider(ctx context.Context, id uuid.UUID) (mailUseCase.PlatformSettingsView, error)
		ReorderPlatformProviders(ctx context.Context, ids []uuid.UUID) (mailUseCase.PlatformSettingsView, error)
		TestPlatformProvider(ctx context.Context, id *uuid.UUID, in *mailModel.SMTPInput, userID uuid.UUID) (mailUseCase.TestResult, error)
		GetEventMailSettings(ctx context.Context, eventID uuid.UUID) (mailUseCase.EventSettingsView, error)
		UpdateEventIdentity(ctx context.Context, eventID uuid.UUID, in mailModel.Identity, by uuid.UUID) (mailUseCase.EventSettingsView, error)
		UpdateEventSMTP(ctx context.Context, eventID uuid.UUID, in mailModel.SMTPInput, by uuid.UUID) (mailUseCase.EventSettingsView, error)
		DeleteEventSMTP(ctx context.Context, eventID uuid.UUID) (mailUseCase.EventSettingsView, error)
		TestEventSMTP(ctx context.Context, eventID uuid.UUID, in *mailModel.SMTPInput, userID uuid.UUID) (mailUseCase.TestResult, error)
		ListEventMailJournal(ctx context.Context, eventID uuid.UUID, f dispatchModel.ListDispatchesFilter) ([]dispatchModel.DispatchDetail, int64, error)
		EventMailJournalFacets(ctx context.Context, eventID uuid.UUID, field string, f dispatchModel.ListDispatchesFilter) (map[string]int64, error)
		ResendEventMail(ctx context.Context, eventID, actorID uuid.UUID, ids []uuid.UUID) []mailUseCase.EventResendResult
	}
)

// smtpRequest is the SMTP form. Password is write-only: empty keeps the
// stored one, ClearPassword removes it.
type smtpRequest struct {
	Host          string `json:"Host"`
	Port          int    `json:"Port"`
	TLSMode       string `json:"TLSMode"`
	Username      string `json:"Username"`
	Password      string `json:"Password"`
	ClearPassword bool   `json:"ClearPassword"`
	// Send limits of this server; null or 0 = not set here (env, then none).
	MaxPerSecond *float64 `json:"MaxPerSecond"`
	DailyQuota   *int     `json:"DailyQuota"`
}

func (r smtpRequest) input() mailModel.SMTPInput {
	return mailModel.SMTPInput{
		Host: r.Host, Port: r.Port, TLSMode: mailModel.TLSMode(r.TLSMode), Username: r.Username,
		Password: r.Password, ClearPassword: r.ClearPassword,
		MaxPerSecond: r.MaxPerSecond, DailyQuota: r.DailyQuota,
	}
}

// providerRequest is the platform SMTP provider form: the SMTP fields plus a
// name, an optional own sender (empty = the platform sender) and the state.
// Enabled omitted keeps the stored state (a new provider is enabled).
type providerRequest struct {
	smtpRequest
	Name    string       `json:"Name"`
	Enabled *bool        `json:"Enabled"`
	Sender  partyRequest `json:"Sender"`
	ReplyTo partyRequest `json:"ReplyTo"`
}

func (r providerRequest) input() mailModel.ProviderInput {
	return mailModel.ProviderInput{
		SMTPInput: r.smtpRequest.input(), Name: r.Name, Enabled: r.Enabled,
		Identity: mailModel.Identity{
			FromName: r.Sender.Name, FromAddress: r.Sender.Address,
			ReplyToName: r.ReplyTo.Name, ReplyToAddress: r.ReplyTo.Address,
		},
	}
}

// providerTestRequest tests a provider: the form values (Host set) with the
// stored password of ID when the password is empty, the stored provider ID, or
// the transport in use (neither).
type providerTestRequest struct {
	smtpRequest
	ID string `json:"ID"`
}

type enabledRequest struct {
	Enabled bool `json:"Enabled"`
}

type orderRequest struct {
	IDs []string `json:"IDs"`
}

// footerRequest is the platform email footer, a Lexical document (the format of
// the email body rich_text blocks); null or empty = default.
type footerRequest struct {
	Content json.RawMessage `json:"Content" swaggertype:"object"`
}

type partyRequest struct {
	Name    string `json:"Name"`
	Address string `json:"Address"`
}

// identityRequest is the sender + Reply-To form; empty fields inherit.
// SendingDomain applies to the platform only (Events send from
// <tag>@SendingDomain) and is ignored on the Event route.
type identityRequest struct {
	Sender        partyRequest `json:"Sender"`
	ReplyTo       partyRequest `json:"ReplyTo"`
	SendingDomain string       `json:"SendingDomain"`
}

func (r identityRequest) input() mailModel.Identity {
	return mailModel.Identity{
		FromName: r.Sender.Name, FromAddress: r.Sender.Address,
		ReplyToName: r.ReplyTo.Name, ReplyToAddress: r.ReplyTo.Address,
	}
}

func NewMailAPIHandler(useCase IUseCase, prot IProtection) *Handler {
	return &Handler{useCase: useCase, prot: prot}
}

func (h *Handler) Init(router *gin.RouterGroup) {
	platform := router.Group("mail/settings")
	platform.GET("", h.prot.Route(authz.AnyOf(authz.SourcePlatform, authz.PlatformSettingsRead), h.prot.RequirePermission(rbac.PermPlatformSettingsRead)), h.getPlatform)
	platform.PUT("identity", h.prot.Route(authz.AnyOf(authz.SourcePlatform, authz.PlatformSettingsUpdate), h.prot.RequirePermission(rbac.PermPlatformSettingsWrite)), h.updatePlatformIdentity)
	platform.PUT("footer", h.prot.Route(authz.AnyOf(authz.SourcePlatform, authz.PlatformSettingsUpdate), h.prot.RequirePermission(rbac.PermPlatformSettingsWrite)), h.updatePlatformFooter)
	platform.POST("footer/preview", h.prot.Route(authz.AnyOf(authz.SourcePlatform, authz.PlatformSettingsRead), h.prot.RequirePermission(rbac.PermPlatformSettingsRead)), h.previewPlatformFooter)
	write := h.prot.RequirePermission(rbac.PermPlatformSettingsWrite)
	platform.POST("providers", h.prot.Route(authz.AnyOf(authz.SourcePlatform, authz.PlatformSettingsUpdate), write), h.createProvider)
	platform.PUT("providers/order", h.prot.Route(authz.AnyOf(authz.SourcePlatform, authz.PlatformSettingsUpdate), write), h.reorderProviders)
	platform.POST("providers/test", h.prot.Route(authz.AnyOf(authz.SourcePlatform, authz.PlatformSettingsUpdate), write), h.testProviderForm)
	platform.PUT("providers/:providerId", h.prot.Route(authz.AnyOf(authz.SourcePlatform, authz.PlatformSettingsUpdate), write), h.updateProvider)
	platform.PATCH("providers/:providerId/enabled", h.prot.Route(authz.AnyOf(authz.SourcePlatform, authz.PlatformSettingsUpdate), write), h.setProviderEnabled)
	platform.DELETE("providers/:providerId", h.prot.Route(authz.AnyOf(authz.SourcePlatform, authz.PlatformSettingsDelete), write), h.deleteProvider)
	platform.POST("providers/:providerId/test", h.prot.Route(authz.AnyOf(authz.SourcePlatform, authz.PlatformSettingsUpdate), write), h.testProvider)

	manage := router.Group("events/:id/manage/mail", h.prot.RequirePermission(rbac.PermSelf))
	manage.GET("", h.prot.Route(authz.AnyOf(authz.SourceEventParam("id"), authz.EventCommsRead).WithData(authz.EventPersonalDataRead), nil), h.getEvent)
	manage.PUT("identity", h.prot.Route(authz.AnyOf(authz.SourceEventParam("id"), authz.EventCommsUpdate), nil), h.writable, h.updateEventIdentity)
	manage.PUT("smtp", h.prot.Route(authz.AnyOf(authz.SourceEventParam("id"), authz.EventCommsUpdate), nil), h.writable, h.updateEventSMTP)
	manage.DELETE("smtp", h.prot.Route(authz.AnyOf(authz.SourceEventParam("id"), authz.EventCommsUpdate), nil), h.writable, h.deleteEventSMTP)
	manage.POST("smtp/test", h.prot.Route(authz.AnyOf(authz.SourceEventParam("id"), authz.EventCommsUpdate), nil), h.writable, h.testEventSMTP)
	manage.GET("journal", h.prot.Route(authz.AnyOf(authz.SourceEventParam("id"), authz.EventCommsRead).WithData(authz.EventPersonalDataRead), nil), h.eventJournal)
	manage.GET("journal/facets", h.prot.Route(authz.AnyOf(authz.SourceEventParam("id"), authz.EventCommsRead).WithData(authz.EventPersonalDataRead), nil), h.eventJournalFacets)
	manage.POST("journal/resend", h.prot.Route(authz.AnyOf(authz.SourceEventParam("id"), authz.EventCommsUpdate), nil),
		middleware.RateLimitPerUser(resendsPerMinute, time.Minute), h.writable, h.resendEventJournal)
}

// getPlatform godoc
// @Summary  Platform mail settings: sender, Reply-To, SMTP; the password is never returned
// @Tags     mail
// @Produce  json
// @Success  200  {object}  response.Response{data=mailUseCase.PlatformSettingsView}
// @Router   /mail/settings [get]
func (h *Handler) getPlatform(ctx *gin.Context) {
	view, err := h.useCase.GetPlatformMailSettings(ctx.Request.Context())
	respond(ctx, view, err)
}

// updatePlatformIdentity godoc
// @Summary  Save the platform sender, Reply-To and sending domain
// @Tags     mail
// @Accept   json
// @Produce  json
// @Param    body  body  identityRequest  true  "Sender and Reply-To"
// @Success  200  {object}  response.Response{data=mailUseCase.PlatformSettingsView}
// @Router   /mail/settings/identity [put]
func (h *Handler) updatePlatformIdentity(ctx *gin.Context) {
	userID, ok := currentUser(ctx)
	if !ok {
		return
	}
	var req identityRequest
	if err := ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	view, err := h.useCase.UpdatePlatformIdentity(ctx.Request.Context(), req.input(), req.SendingDomain, userID)
	respond(ctx, view, err)
}

// updatePlatformFooter godoc
// @Summary  Save the platform email footer document (empty restores the default)
// @Tags     mail
// @Accept   json
// @Produce  json
// @Param    body  body  footerRequest  true  "Footer document"
// @Success  200  {object}  response.Response{data=mailUseCase.PlatformSettingsView}
// @Router   /mail/settings/footer [put]
func (h *Handler) updatePlatformFooter(ctx *gin.Context) {
	userID, ok := currentUser(ctx)
	if !ok {
		return
	}
	var req footerRequest
	if err := ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	view, err := h.useCase.UpdatePlatformFooter(ctx.Request.Context(), req.Content, userID)
	respond(ctx, view, err)
}

// previewPlatformFooter godoc
// @Summary  Render an unsaved footer document as it would be sent
// @Tags     mail
// @Accept   json
// @Produce  json
// @Param    body  body  footerRequest  true  "Footer document"
// @Success  200  {object}  response.Response{data=mailUseCase.FooterPreview}
// @Router   /mail/settings/footer/preview [post]
func (h *Handler) previewPlatformFooter(ctx *gin.Context) {
	var req footerRequest
	if err := ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	preview, err := h.useCase.PreviewPlatformFooter(ctx.Request.Context(), req.Content)
	respond(ctx, preview, err)
}

// createProvider godoc
// @Summary  Add a platform SMTP provider (last in the priority order)
// @Tags     mail
// @Accept   json
// @Produce  json
// @Param    body  body  providerRequest  true  "Provider"
// @Success  200  {object}  response.Response{data=mailUseCase.PlatformSettingsView}
// @Router   /mail/settings/providers [post]
func (h *Handler) createProvider(ctx *gin.Context) {
	userID, ok := currentUser(ctx)
	if !ok {
		return
	}
	var req providerRequest
	if err := ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	view, err := h.useCase.CreatePlatformProvider(ctx.Request.Context(), req.input(), userID)
	if err == nil && len(view.Providers) > 0 {
		// A new provider goes to the end of the priority order.
		audit.AddCreated(ctx, "mail-provider", view.Providers[len(view.Providers)-1].ID.String())
	}
	respond(ctx, view, err)
}

// updateProvider godoc
// @Summary  Save a platform SMTP provider (empty password keeps the stored one)
// @Tags     mail
// @Accept   json
// @Produce  json
// @Param    providerId  path  string           true  "Provider ID"
// @Param    body        body  providerRequest  true  "Provider"
// @Success  200  {object}  response.Response{data=mailUseCase.PlatformSettingsView}
// @Router   /mail/settings/providers/{providerId} [put]
func (h *Handler) updateProvider(ctx *gin.Context) {
	id, ok := parseProviderID(ctx)
	if !ok {
		return
	}
	userID, ok := currentUser(ctx)
	if !ok {
		return
	}
	var req providerRequest
	if err := ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	view, err := h.useCase.UpdatePlatformProvider(ctx.Request.Context(), id, req.input(), userID)
	respond(ctx, view, err)
}

// setProviderEnabled godoc
// @Summary  Switch a platform SMTP provider on or off
// @Tags     mail
// @Accept   json
// @Produce  json
// @Param    providerId  path  string          true  "Provider ID"
// @Param    body        body  enabledRequest  true  "State"
// @Success  200  {object}  response.Response{data=mailUseCase.PlatformSettingsView}
// @Router   /mail/settings/providers/{providerId}/enabled [patch]
func (h *Handler) setProviderEnabled(ctx *gin.Context) {
	id, ok := parseProviderID(ctx)
	if !ok {
		return
	}
	userID, ok := currentUser(ctx)
	if !ok {
		return
	}
	var req enabledRequest
	if err := ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	view, err := h.useCase.SetPlatformProviderEnabled(ctx.Request.Context(), id, req.Enabled, userID)
	respond(ctx, view, err)
}

// deleteProvider godoc
// @Summary  Delete a platform SMTP provider
// @Tags     mail
// @Produce  json
// @Param    providerId  path  string  true  "Provider ID"
// @Success  200  {object}  response.Response{data=mailUseCase.PlatformSettingsView}
// @Router   /mail/settings/providers/{providerId} [delete]
func (h *Handler) deleteProvider(ctx *gin.Context) {
	id, ok := parseProviderID(ctx)
	if !ok {
		return
	}
	view, err := h.useCase.DeletePlatformProvider(ctx.Request.Context(), id)
	respond(ctx, view, err)
}

// reorderProviders godoc
// @Summary  Set the provider priority order (listed IDs first, in that order)
// @Tags     mail
// @Accept   json
// @Produce  json
// @Param    body  body  orderRequest  true  "Provider IDs in priority order"
// @Success  200  {object}  response.Response{data=mailUseCase.PlatformSettingsView}
// @Router   /mail/settings/providers/order [put]
func (h *Handler) reorderProviders(ctx *gin.Context) {
	var req orderRequest
	if err := ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	ids := make([]uuid.UUID, 0, len(req.IDs))
	for _, raw := range req.IDs {
		id, err := uuid.FromString(raw)
		if err != nil {
			response.AbortWithBadRequest(ctx, err)
			return
		}
		ids = append(ids, id)
	}
	view, err := h.useCase.ReorderPlatformProviders(ctx.Request.Context(), ids)
	respond(ctx, view, err)
}

// testProvider godoc
// @Summary  Send a test email to the current user through a stored provider
// @Tags     mail
// @Produce  json
// @Param    providerId  path  string  true  "Provider ID"
// @Success  200  {object}  response.Response{data=mailUseCase.TestResult}
// @Router   /mail/settings/providers/{providerId}/test [post]
func (h *Handler) testProvider(ctx *gin.Context) {
	id, ok := parseProviderID(ctx)
	if !ok {
		return
	}
	userID, ok := currentUser(ctx)
	if !ok {
		return
	}
	result, err := h.useCase.TestPlatformProvider(ctx.Request.Context(), &id, nil, userID)
	respond(ctx, result, err)
}

// testProviderForm godoc
// @Summary  Send a test email through unsaved provider form values, or the transport in use
// @Description  With Host: the form values (an empty password uses the stored one of the provider ID, when given). Without Host and ID: the transport platform mail goes out through now (SMTP_* env, or the first available provider).
// @Tags     mail
// @Accept   json
// @Produce  json
// @Param    body  body  providerTestRequest  false  "Form values; empty body tests the transport in use"
// @Success  200  {object}  response.Response{data=mailUseCase.TestResult}
// @Router   /mail/settings/providers/test [post]
func (h *Handler) testProviderForm(ctx *gin.Context) {
	userID, ok := currentUser(ctx)
	if !ok {
		return
	}
	var req providerTestRequest
	if err := ctx.ShouldBindJSON(&req); err != nil && !errors.Is(err, io.EOF) {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	var id *uuid.UUID
	if req.ID != "" {
		parsed, err := uuid.FromString(req.ID)
		if err != nil {
			response.AbortWithBadRequest(ctx, err)
			return
		}
		id = &parsed
	}
	var in *mailModel.SMTPInput
	if req.Host != "" {
		form := req.input()
		in = &form
	}
	result, err := h.useCase.TestPlatformProvider(ctx.Request.Context(), id, in, userID)
	respond(ctx, result, err)
}

// getEvent godoc
// @Summary  Event mail settings: sender, Reply-To, Event SMTP
// @Tags     event-mail
// @Produce  json
// @Param    id  path  string  true  "Event ID"
// @Success  200  {object}  response.Response{data=mailUseCase.EventSettingsView}
// @Router   /events/{id}/manage/mail [get]
func (h *Handler) getEvent(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	view, err := h.useCase.GetEventMailSettings(ctx.Request.Context(), eventID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	private, err := h.seesPrivate(ctx, eventID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	if !private && view.SMTP != nil {
		smtp := *view.SMTP
		smtp.Username = ""
		view.SMTP = &smtp
	}
	respond(ctx, view, nil)
}

// updateEventIdentity godoc
// @Summary  Save the Event sender and Reply-To (empty fields inherit)
// @Tags     event-mail
// @Accept   json
// @Produce  json
// @Param    id    path  string           true  "Event ID"
// @Param    body  body  identityRequest  true  "Sender and Reply-To"
// @Success  200  {object}  response.Response{data=mailUseCase.EventSettingsView}
// @Router   /events/{id}/manage/mail/identity [put]
func (h *Handler) updateEventIdentity(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	userID, ok := currentUser(ctx)
	if !ok {
		return
	}
	var req identityRequest
	if err := ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	view, err := h.useCase.UpdateEventIdentity(ctx.Request.Context(), eventID, req.input(), userID)
	respond(ctx, view, err)
}

// updateEventSMTP godoc
// @Summary  Save the Event SMTP (participant mail); failures fall back to the platform SMTP
// @Tags     event-mail
// @Accept   json
// @Produce  json
// @Param    id    path  string       true  "Event ID"
// @Param    body  body  smtpRequest  true  "SMTP settings"
// @Success  200  {object}  response.Response{data=mailUseCase.EventSettingsView}
// @Router   /events/{id}/manage/mail/smtp [put]
func (h *Handler) updateEventSMTP(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	userID, ok := currentUser(ctx)
	if !ok {
		return
	}
	var req smtpRequest
	if err := ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	view, err := h.useCase.UpdateEventSMTP(ctx.Request.Context(), eventID, req.input(), userID)
	respond(ctx, view, err)
}

// deleteEventSMTP godoc
// @Summary  Remove the Event SMTP (use the platform SMTP)
// @Tags     event-mail
// @Produce  json
// @Param    id  path  string  true  "Event ID"
// @Success  200  {object}  response.Response{data=mailUseCase.EventSettingsView}
// @Router   /events/{id}/manage/mail/smtp [delete]
func (h *Handler) deleteEventSMTP(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	view, err := h.useCase.DeleteEventSMTP(ctx.Request.Context(), eventID)
	respond(ctx, view, err)
}

// testEventSMTP godoc
// @Summary  Send a test email as the Event through its SMTP to the current user
// @Tags     event-mail
// @Accept   json
// @Produce  json
// @Param    id    path  string       true   "Event ID"
// @Param    body  body  smtpRequest  false  "SMTP settings under test; empty body tests the stored ones"
// @Success  200  {object}  response.Response{data=mailUseCase.TestResult}
// @Router   /events/{id}/manage/mail/smtp/test [post]
func (h *Handler) testEventSMTP(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	userID, ok := currentUser(ctx)
	if !ok {
		return
	}
	in, ok := optionalSMTP(ctx)
	if !ok {
		return
	}
	result, err := h.useCase.TestEventSMTP(ctx.Request.Context(), eventID, in, userID)
	respond(ctx, result, err)
}

// resendsPerMinute is how often one organizer may ask for failed messages to be sent again.
const resendsPerMinute = 10

// eventJournal godoc
// @Summary  Event delivery journal (the filters of /notifications/dispatches, Event forced)
// @Tags     event-mail
// @Produce  json
// @Param    id         path   string    true   "Event ID"
// @Param    type       query  []string  false  "notification type (repeat: any of them)"  collectionFormat(multi)
// @Param    status     query  []string  false  "dispatch status (repeat: any of them)"  collectionFormat(multi)
// @Param    channel    query  []string  false  "target channel (email, in_app) (repeat: any of them)"  collectionFormat(multi)
// @Param    result     query  []string  false  "target status (done, skipped, deferred, error) (repeat: any of them)"  collectionFormat(multi)
// @Param    transport  query  []string  false  "email route (event, platform) (repeat: any of them)"  collectionFormat(multi)
// @Param    recipient  query  string    false  "part of the recipient email or name; ignored without the right to personal data"
// @Param    from       query  string    false  "created at or after (RFC 3339)"
// @Param    to         query  string    false  "created before (RFC 3339)"
// @Param    sortBy     query  string    false  "type | recipient | status | created"
// @Param    sortDir    query  string    false  "asc | desc (default desc)"
// @Param    page       query  int       false  "page number (default 1)"
// @Param    pageSize   query  int       false  "page size (default 50)"
// @Success  200  {object}  response.Response
// @Router   /events/{id}/manage/mail/journal [get]
//
// A reader without the right to personal data can neither search nor order by the recipient: both would tell the masked
// address.
func (h *Handler) eventJournal(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	f, page, ok := stats.ParseJournalPage(ctx)
	if !ok {
		return
	}
	private, err := h.seesPrivate(ctx, eventID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	if !private {
		f.Recipient = ""
		if f.SortBy == "recipient" {
			f.SortBy, f.SortDir = "", ""
		}
	}
	rows, total, err := h.useCase.ListEventMailJournal(ctx.Request.Context(), eventID, f)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	if !private {
		rows = dispatchModel.MaskRecipients(rows)
	}
	stats.WriteEventJournalPage(ctx, rows, total, page)
}

// eventJournalFacets godoc
// @Summary  Facet counts of the Event delivery journal
// @Description How many dispatches of the Event have each value of field under the other filters of the list.
// @Tags     event-mail
// @Produce  json
// @Param    id     path   string  true  "Event ID"
// @Param    field  query  string  true  "type | status | channel | result | transport"
// @Success  200  {object}  response.Response
// @Router   /events/{id}/manage/mail/journal/facets [get]
func (h *Handler) eventJournalFacets(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	f, _, ok := stats.ParseJournalFilter(ctx)
	if !ok {
		return
	}
	private, err := h.seesPrivate(ctx, eventID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	if !private {
		f.Recipient = "" // the counts of a search by address would tell the address
	}
	counts, err := h.useCase.EventMailJournalFacets(ctx.Request.Context(), eventID, ctx.Query("field"), f)
	if errors.Is(err, mailUseCase.ErrUnknownFacetField) {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	ctx.Header("Cache-Control", "private, no-store")
	response.AbortWithData(ctx, gin.H{"Counts": counts})
}

// resendEventJournal godoc
// @Summary  Send the failed deliveries of the Event's messages again
// @Description 1 to 50 dispatches of this Event; one result per dispatch. A message with a code or a sign-in link is never sent again; a skipped address is not forced.
// @Tags     event-mail
// @Accept   json
// @Produce  json
// @Param    id  path  string  true  "Event ID"
// @Success  200  {object}  response.Response
// @Router   /events/{id}/manage/mail/journal/resend [post]
func (h *Handler) resendEventJournal(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	userID, ok := currentUser(ctx)
	if !ok {
		return
	}
	var req struct {
		DispatchIDs []uuid.UUID `json:"DispatchIDs"`
	}
	if err := ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	if len(req.DispatchIDs) == 0 || len(req.DispatchIDs) > mailUseCase.MaxEventResend {
		response.AbortWithBadRequest(ctx, errors.New("provide 1 to 50 dispatches"))
		return
	}
	stats.WriteResendResults(ctx, h.useCase.ResendEventMail(ctx.Request.Context(), eventID, userID, req.DispatchIDs))
}

// writable refuses a change of the mail of an archived event.
func (h *Handler) writable(ctx *gin.Context) {
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	middleware.RequireEventWritable(ctx, h.useCase, eventID)
}

// seesPrivate: whether the caller sees the addresses and the SMTP username in full.
func (h *Handler) seesPrivate(ctx *gin.Context, eventID uuid.UUID) (bool, error) {
	return middleware.SeesEventPersonalData(ctx, eventID)
}

// optionalSMTP reads an optional SMTP form: an empty body (or {}) means
// "test the stored settings".
func optionalSMTP(ctx *gin.Context) (*mailModel.SMTPInput, bool) {
	var req smtpRequest
	if err := ctx.ShouldBindJSON(&req); err != nil {
		if errors.Is(err, io.EOF) {
			return nil, true
		}
		response.AbortWithBadRequest(ctx, err)
		return nil, false
	}
	if req.Host == "" {
		return nil, true
	}
	in := req.input()
	return &in, true
}

func currentUser(ctx *gin.Context) (uuid.UUID, bool) {
	claims, ok := rbac.CurrentUserSessionFromContext(ctx.Request.Context())
	if !ok {
		response.AbortWithUnauthenticated(ctx)
		return uuid.Nil, false
	}
	return claims.UserID, true
}

func parseProviderID(ctx *gin.Context) (uuid.UUID, bool) {
	id, err := uuid.FromString(ctx.Param("providerId"))
	if err != nil {
		response.AbortWithBadRequest(ctx, err)
		return uuid.Nil, false
	}
	return id, true
}

func parseEventID(ctx *gin.Context) (uuid.UUID, bool) {
	id, err := uuid.FromString(ctx.Param("id"))
	if err != nil {
		response.AbortWithBadRequest(ctx, err)
		return uuid.Nil, false
	}
	return id, true
}

func respond(ctx *gin.Context, data any, err error) {
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithData(ctx, data)
}
