package eventself

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/authz"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/clientaddr"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/middleware"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	authModel "github.com/cybericebox/platform/backend/internal/model/auth"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	authUseCase "github.com/cybericebox/platform/backend/internal/useCase/auth"
)

// The participant's side of the sign-in by entry code: two routes of the event site without a session, and the step
// of an unfinished account right after.

// signInCodeBrowserCookie names the browser so its wrong tries are counted apart from the others behind one address.
const signInCodeBrowserCookie = "__Host-cib_code_browser"

const signInCodeBrowserMaxAge = 24 * 60 * 60

// SessionCookieSetter writes the cookie of a session limited to one event.
type SessionCookieSetter func(ctx *gin.Context, value string)

// SignInCodeUseCase is the port of the sign-in by entry code.
type SignInCodeUseCase interface {
	EventCodeSignInEnabled(ctx context.Context, eventID uuid.UUID) (bool, error)
	SignInWithEventCode(ctx context.Context, in authUseCase.EventCodeSignIn) (string, error)
	GetEventProfileStep(ctx context.Context, userID uuid.UUID) (authUseCase.EventProfileStep, error)
	CompleteEventProfileStep(ctx context.Context, userID uuid.UUID, firstName, lastName string, accepted []string) error
}

func (h *Handler) initSignInCode(router *gin.RouterGroup, resolveSite gin.HandlerFunc) {
	if h.openSession == nil {
		return
	}
	// Public flows: the code itself is the credential. The general limiter counts them (UngatedPublicRoutes). The site
	// is resolved without the visibility gate: a closed event takes codes too, and a tag without an event answers alike.
	codeEntry := router.Group("events/self/sign-in-code", resolveSite)
	codeEntry.GET("", h.prot.Route(authz.PublicRoute(""), nil), h.signInCodeStatus)
	codeEntry.POST("", h.prot.Route(authz.PublicRoute(""), nil), h.signInByCode)
}

type signInCodeStatusResponse struct {
	Enabled bool `json:"Enabled"`
}

type signInByCodeRequest struct {
	// Code as typed: any case, the dash optional.
	Code string `json:"Code" binding:"required,max=32"`
}

// signInCodeStatus godoc
// @Summary Whether the event of the site takes an entry code instead of the account sign-in
// @Tags events-self
// @Produce json
// @Success 200 {object} response.Response{data=signInCodeStatusResponse}
// @Router /events/self/sign-in-code [get]
func (h *Handler) signInCodeStatus(ctx *gin.Context) {
	tenant, ok := middleware.EventTenantFromContext(ctx.Request.Context())
	if !ok {
		response.AbortWithNotFound(ctx)
		return
	}
	// An event that lets no visitor in, or none at all, says the same: the neutral page takes a code.
	enabled := true
	if tenant.Public {
		var err error
		if enabled, err = h.signIn.EventCodeSignInEnabled(ctx.Request.Context(), tenant.EventID); err != nil {
			response.AbortWithError(ctx, err)
			return
		}
	}
	ctx.Header("Cache-Control", "no-store")
	response.AbortWithData(ctx, signInCodeStatusResponse{Enabled: enabled})
}

// signInByCode godoc
// @Summary Sign in to this event with an entry code from the organizer
// @Description Opens a session limited to the event. 400 for a wrong, used or expired code (one answer), 409 when the switch is off, 429 with Retry-After after too many wrong codes.
// @Tags events-self
// @Accept json
// @Produce json
// @Param body body signInByCodeRequest true "code"
// @Success 200 {object} response.Response
// @Failure 400 {object} response.Response
// @Failure 429 {object} response.Response
// @Router /events/self/sign-in-code [post]
func (h *Handler) signInByCode(ctx *gin.Context) {
	tenant, ok := middleware.EventTenantFromContext(ctx.Request.Context())
	if !ok {
		response.AbortWithNotFound(ctx)
		return
	}
	var req signInByCodeRequest
	if err := ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	browser, err := codeBrowser(ctx)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	address := clientaddr.FromRequest(ctx.Request)
	eventID, hidden := tenant.EventID, !tenant.Public
	if !tenant.Open {
		// Nobody signs in to it: the tries are counted against a stand-in of the tag, like those of a real event.
		eventID = uuid.NewV5(uuid.NamespaceDNS, "sign-in-code:"+tenant.Tag)
	}
	cookie, err := h.signIn.SignInWithEventCode(ctx.Request.Context(), authUseCase.EventCodeSignIn{
		EventID: eventID, Hidden: hidden, Code: req.Code, Browser: browser, Address: address,
		Meta: authModel.SessionMetadata{UserAgent: ctx.Request.UserAgent(), IP: authModel.SessionIP(address)},
	})
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	h.openSession(ctx, cookie)
	response.AbortWithSuccess(ctx)
}

type profileStepResponse struct {
	// Required: the event opens only after the step.
	Required  bool   `json:"Required"`
	FirstName string `json:"FirstName"`
	LastName  string `json:"LastName"`
	// Documents are the documents to accept: "terms", "privacy".
	Documents []string `json:"Documents"`
}

type completeProfileStepRequest struct {
	// FirstName and LastName fill only an empty name.
	FirstName         string   `json:"FirstName" binding:"max=100"`
	LastName          string   `json:"LastName" binding:"max=100"`
	AcceptedDocuments []string `json:"AcceptedDocuments" binding:"max=10"`
}

// stepPerson is the person of an event-only session; the step exists for no other session.
func (h *Handler) stepPerson(ctx *gin.Context) (uuid.UUID, bool) {
	claims, ok := rbac.CurrentUserSessionFromContext(ctx.Request.Context())
	if !ok || claims.EventID == uuid.Nil || h.signIn == nil {
		response.AbortWithNotFound(ctx)
		return uuid.Nil, false
	}
	return claims.UserID, true
}

// profileStep godoc
// @Summary What the event asks of an unfinished account before it opens
// @Description For a session opened with an entry code; 404 for any other.
// @Tags events-self
// @Produce json
// @Success 200 {object} response.Response{data=profileStepResponse}
// @Router /events/self/profile-step [get]
func (h *Handler) profileStep(ctx *gin.Context) {
	userID, ok := h.stepPerson(ctx)
	if !ok {
		return
	}
	step, err := h.signIn.GetEventProfileStep(ctx.Request.Context(), userID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	ctx.Header("Cache-Control", "private, no-store")
	response.AbortWithData(ctx, profileStepResponse{Required: step.Required, FirstName: step.FirstName, LastName: step.LastName, Documents: step.Documents})
}

// completeProfileStep godoc
// @Summary Give the name and accept the documents before the event opens
// @Tags events-self
// @Accept json
// @Produce json
// @Param body body completeProfileStepRequest true "name and accepted documents"
// @Success 200 {object} response.Response
// @Failure 400 {object} response.Response
// @Router /events/self/profile-step [post]
func (h *Handler) completeProfileStep(ctx *gin.Context) {
	userID, ok := h.stepPerson(ctx)
	if !ok {
		return
	}
	var req completeProfileStepRequest
	if err := ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	if err := h.signIn.CompleteEventProfileStep(ctx.Request.Context(), userID, req.FirstName, req.LastName, req.AcceptedDocuments); err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithSuccess(ctx)
}

// codeBrowser is the browser's own random name, set on its first try.
func codeBrowser(ctx *gin.Context) (string, error) {
	if value, err := ctx.Cookie(signInCodeBrowserCookie); err == nil && value != "" && len(value) <= 64 {
		return value, nil
	}
	raw := make([]byte, 16)
	if _, err := rand.Read(raw); err != nil {
		return "", err
	}
	value := hex.EncodeToString(raw)
	ctx.SetSameSite(http.SameSiteStrictMode)
	ctx.SetCookie(signInCodeBrowserCookie, value, signInCodeBrowserMaxAge, "/", "", true, true)
	return value, nil
}
