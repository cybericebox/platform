package auth

import (
	"crypto/subtle"
	"errors"

	"net/http"
	"net/url"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/rs/zerolog/log"

	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/protection"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	authModel "github.com/cybericebox/platform/backend/internal/model/auth"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	userModel "github.com/cybericebox/platform/backend/internal/model/user"
	authUseCase "github.com/cybericebox/platform/backend/internal/useCase/auth"
)

// The OAuth cookies carry the __Host- prefix: the browser then accepts them only from this exact host
// (Secure, Path=/, no Domain), so a script on a sibling subdomain of the registrable domain cannot
// plant its own state or setup token here ("cookie tossing").
const (
	oauthIntentCookie      = "__Host-cib_oauth_intent"
	oauthSetupTokenCookie  = "__Host-cib_oauth_setup_token"
	oauthSetupAcceptCookie = "__Host-cib_oauth_setup_accept"
	oauthStateCookie       = "__Host-cib_oauth_state"
	oauthLinkSessionCookie = "__Host-cib_oauth_link_sid"
	// googleLinkTicketCookie holds the opaque ticket of a Google link waiting for the owner's confirmation.
	googleLinkTicketCookie = "__Host-cib_google_link"
	// oauthCookiePath is "/" because __Host- requires it.
	oauthCookiePath = "/"
)

// loginHint is the address Google's chooser preselects: the one in the query, else the last sign-in address this
// browser remembers (the cookie), else none.
func (h *Handler) loginHint(ctx *gin.Context) string {
	if hint := ctx.Query("login_hint"); hint != "" {
		return hint
	}
	if !protection.HasFunctionalConsent(ctx) {
		return ""
	}
	return lastEmail(ctx)
}

// redirectFromQuery validates the ?return_to= query param against the platform
// domain, returning "" for missing/untrusted input — GetGoogleLoginURL then
// resolves "" to the default landing page at callback time.
func (h *Handler) redirectFromQuery(ctx *gin.Context) string {
	raw := ctx.Query("return_to")
	if raw == "" || !h.useCase.IsTrustedRedirect(raw) {
		return ""
	}
	return raw
}

// googleRedirect godoc
// @Summary  Begin Google sign-in (redirects to Google OAuth)
// @Tags     auth
// @Param    return_to   query  string  false  "post-auth landing URL"
// @Param    login_hint  query  string  false  "email address the Google account chooser preselects"
// @Success  307
// @Failure  500  {object}  response.Response
// @Router   /auth/google [get]
// googleRedirect starts Google sign-in (no intent cookie → callback treats as sign-in).
func (h *Handler) googleRedirect(ctx *gin.Context) {
	url, state, err := h.useCase.GetGoogleLoginURL(
		h.redirectFromQuery(ctx),
		h.loginHint(ctx),
	)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	ctx.SetSameSite(http.SameSiteLaxMode)
	ctx.SetCookie(oauthStateCookie, state, h.oauthCookieMaxAge, oauthCookiePath, "", true, true)
	response.TemporaryRedirect(ctx, url)
}

// googleRegisterRedirect godoc
// @Summary  Begin Google registration (sets register intent cookie, redirects to Google OAuth)
// @Tags     auth
// @Param    return_to   query  string  false  "post-registration landing URL (kept on /setup)"
// @Param    login_hint  query  string  false  "email address the Google account chooser preselects"
// @Success  307
// @Failure  500  {object}  response.Response
// @Router   /auth/google/register [get]
// googleRegisterRedirect starts register-with-Google (sets the register intent cookie).
func (h *Handler) googleRegisterRedirect(ctx *gin.Context) {
	url, state, err := h.useCase.GetGoogleLoginURL(
		h.redirectFromQuery(ctx),
		h.loginHint(ctx),
	)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	ctx.SetSameSite(http.SameSiteLaxMode)
	ctx.SetCookie(oauthStateCookie, state, h.oauthCookieMaxAge, oauthCookiePath, "", true, true)
	ctx.SetCookie(oauthIntentCookie, "register", h.oauthCookieMaxAge, oauthCookiePath, "", true, true)
	response.TemporaryRedirect(ctx, url)
}

type googleSetupRequest struct {
	Token string `json:"Token" binding:"required"`
	// AcceptedDocuments are the documents accepted before the button: the registration is finished on the return.
	AcceptedDocuments []string `json:"AcceptedDocuments"`
	Redirect          string   `json:"Redirect"`
}

// googleSetup godoc
// @Summary  Finish the registration with Google (returns the consent URL to navigate to)
// @Tags     auth
// @Accept   json
// @Produce  json
// @Param    body  body      googleSetupRequest  true  "setup token and accepted documents"
// @Success  200   {object}  response.Response{data=googleLinkResponse}
// @Failure  400   {object}  response.Response
// @Failure  500   {object}  response.Response
// @Router   /auth/setup/google [post]
// googleSetup is a POST of the setup page, not a link: the acceptance of the documents must come from the person on
// that page. The chooser is hinted with the account's own address, the only identity accepted.
func (h *Handler) googleSetup(ctx *gin.Context) {
	var req googleSetupRequest
	if err := ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	for _, name := range req.AcceptedDocuments {
		if !userModel.ValidLegalDocument(name) {
			response.AbortWithBadRequest(ctx, errors.New("AcceptedDocuments: unknown document"))
			return
		}
	}
	if err := h.useCase.DocumentsAccepted(req.AcceptedDocuments); err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	returnTo := ""
	if req.Redirect != "" && h.useCase.IsTrustedRedirect(req.Redirect) {
		returnTo = req.Redirect
	}
	url, state, err := h.useCase.GetGoogleSetupURL(ctx.Request.Context(), req.Token, returnTo)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	ctx.SetSameSite(http.SameSiteLaxMode)
	ctx.SetCookie(oauthStateCookie, state, h.oauthCookieMaxAge, oauthCookiePath, "", true, true)
	ctx.SetCookie(oauthIntentCookie, "setup", h.oauthCookieMaxAge, oauthCookiePath, "", true, true)
	ctx.SetCookie(oauthSetupTokenCookie, req.Token, h.oauthCookieMaxAge, oauthCookiePath, "", true, true)
	ctx.SetCookie(oauthSetupAcceptCookie, strings.Join(req.AcceptedDocuments, "."), h.oauthCookieMaxAge, oauthCookiePath, "", true, true)
	response.AbortWithData(ctx, googleLinkResponse{URL: url})
}

// googleCallback godoc
// @Summary  Google OAuth callback — dispatches by intent cookie (sign-in / register / setup)
// @Tags     auth
// @Param    code   query     string  true  "OAuth authorization code"
// @Param    state  query     string  true  "OAuth state"
// @Success  307
// @Failure  400  {object}  response.Response
// @Failure  401  {object}  response.Response
// @Failure  500  {object}  response.Response
// @Router   /auth/google/callback [get]
// googleCallback is the single Google OAuth redirect target; it dispatches by the
// short-lived intent cookie (absent = sign-in), which it reads and clears. Every
// redirect target here is an ABSOLUTE https://id.<domain>/... URL: this handler
// runs on api.<domain>, not on the id frontend's own host, so a relative
// Location would 404 against the API.
func (h *Handler) googleCallback(ctx *gin.Context) {
	code := ctx.Query("code")
	state := ctx.Query("state")

	// CSRF / login-fixation guard: verify the state cookie double-submit binding.
	stateCookie, _ := ctx.Cookie(oauthStateCookie)
	ctx.SetSameSite(http.SameSiteLaxMode)
	ctx.SetCookie(oauthStateCookie, "", -1, oauthCookiePath, "", true, true)
	if stateCookie == "" || subtle.ConstantTimeCompare([]byte(stateCookie), []byte(state)) != 1 {
		h.googleErrorRedirect(ctx, "/sign-in/", "failed", "")
		return
	}

	intent, _ := ctx.Cookie(oauthIntentCookie)
	ctx.SetSameSite(http.SameSiteLaxMode)
	ctx.SetCookie(oauthIntentCookie, "", -1, oauthCookiePath, "", true, true)

	meta := sessionMetadata(ctx)

	switch intent {
	case "register":
		res, err := h.useCase.BeginGoogleRegistration(
			ctx.Request.Context(),
			code,
			state,
			meta,
		)
		if awaitingSecondStep(ctx, err) {
			response.TemporaryRedirect(ctx, h.hosts.IDURL(secondStepPage))
			return
		}
		if err != nil {
			switch {
			case errors.Is(err, authModel.ErrAuthAccountBlocked.Err()):
				h.googleErrorRedirect(ctx, "/sign-in/", "blocked", "")
			case errors.Is(err, authModel.ErrAuthGoogleOtherLinked.Err()):
				h.googleErrorRedirect(ctx, "/sign-in/", "other_google", "")
			case errors.Is(err, authModel.ErrAuthAccountExistsSignIn.Err()):
				// Email owned by an active account without Google: sign in there
				// (Google can then be linked from the profile). Never auto-link.
				h.googleErrorRedirect(ctx, "/sign-in/", "already_registered", "")
			case errors.Is(err, authModel.ErrAuthGoogleEmailNotVerified.Err()):
				h.googleErrorRedirect(ctx, "/sign-up/", "email_not_verified", "")
			default:
				logGoogleFailure(intent, err)
				h.googleErrorRedirect(ctx, "/sign-up/", "failed", "")
			}
			return
		}
		if res.SessionCookie != "" {
			// Google already linked to a finished account: plain sign-in.
			h.startSession(ctx, res.SessionCookie)
			response.TemporaryRedirect(ctx, res.Redirect)
			return
		}
		response.TemporaryRedirect(ctx, h.setupURL(res.SetupToken, res.ReturnTo, ""))

	case "setup":
		setupToken, _ := ctx.Cookie(oauthSetupTokenCookie)
		ctx.SetSameSite(http.SameSiteLaxMode)
		ctx.SetCookie(oauthSetupTokenCookie, "", -1, oauthCookiePath, "", true, true)
		if setupToken == "" {
			h.googleErrorRedirect(ctx, "/sign-in/", "failed", "")
			return
		}
		var accepted []string
		if raw, _ := ctx.Cookie(oauthSetupAcceptCookie); raw != "" {
			accepted = strings.Split(raw, ".")
		}
		ctx.SetSameSite(http.SameSiteLaxMode)
		ctx.SetCookie(oauthSetupAcceptCookie, "", -1, oauthCookiePath, "", true, true)
		cookie, redirect, returnTo, err := h.useCase.FinishSetupWithGoogle(ctx.Request.Context(), setupToken, code, state, accepted, meta)
		if awaitingSecondStep(ctx, err) {
			response.TemporaryRedirect(ctx, h.hosts.IDURL(secondStepPage))
			return
		}
		// Linked, but the profile gave no full name: the page asks for it.
		if errors.Is(err, userModel.ErrUserNameRequired.Err()) || errors.Is(err, userModel.ErrUserNameInvalid.Err()) || errors.Is(err, authModel.ErrTosNotAccepted.Err()) {
			response.TemporaryRedirect(ctx, h.setupURL(setupToken, returnTo, ""))
			return
		}
		if err != nil {
			// The setup token is still ours: back to setup with a link error
			// rather than a generic sign-in failure. A Google account with another
			// address gets its own code, so the page can name the address to pick.
			errCode := "link_failed"
			switch {
			case errors.Is(err, authModel.ErrAuthGoogleEmailMismatch.Err()):
				errCode = "email_mismatch"
			case errors.Is(err, authModel.ErrAuthGoogleOtherLinked.Err()):
				errCode = "other_google"
			default:
				logGoogleFailure(intent, err)
			}
			response.TemporaryRedirect(ctx, h.setupURL(setupToken, returnTo, errCode))
			return
		}
		h.startSession(ctx, cookie)
		response.TemporaryRedirect(ctx, redirect)

	case "link":
		// Read and immediately clear the Lax link-session cookie (single-use).
		sessVal, _ := ctx.Cookie(oauthLinkSessionCookie)
		ctx.SetSameSite(http.SameSiteLaxMode)
		ctx.SetCookie(oauthLinkSessionCookie, "", -1, oauthCookiePath, "", true, true)
		if sessVal == "" {
			response.TemporaryRedirect(
				ctx,
				h.hosts.IDURL("/profile/?error=link_failed"),
			)
			return
		}
		if err := h.useCase.LinkGoogleToAccountFromOAuth(
			ctx.Request.Context(),
			sessVal,
			code,
			state,
		); err != nil {
			// A Google account with another address gets its own code: the
			// connections section names the address to pick.
			target := "/profile/?error=link_failed"
			if errors.Is(err, authModel.ErrAuthGoogleEmailMismatch.Err()) {
				target = "/profile/?tab=connections&error=email_mismatch"
			} else {
				logGoogleFailure(intent, err)
			}
			response.TemporaryRedirect(ctx, h.hosts.IDURL(target))
			return
		}
		response.TemporaryRedirect(
			ctx,
			h.hosts.IDURL("/profile/?tab=connections"),
		)

	default: // sign-in
		cookie, redirect, err := h.useCase.GoogleAuth(ctx.Request.Context(), code, state, meta)
		if awaitingSecondStep(ctx, err) {
			response.TemporaryRedirect(ctx, h.hosts.IDURL(secondStepPage))
			return
		}
		if err != nil {
			var unfinished *authUseCase.SetupRequiredError
			if errors.As(err, &unfinished) {
				response.TemporaryRedirect(ctx, h.setupURL(unfinished.Token, unfinished.ReturnTo, ""))
				return
			}
			var confirm *authUseCase.GoogleLinkConfirmError
			if errors.As(err, &confirm) {
				// The owner confirms first: the ticket goes to the browser in a cookie, never in the URL.
				ctx.SetSameSite(http.SameSiteLaxMode)
				ctx.SetCookie(googleLinkTicketCookie, confirm.Ticket, googleLinkTicketMaxAge, oauthCookiePath, "", true, true)
				target := "/google-link/"
				if confirm.ReturnTo != "" {
					target += "?return_to=" + url.QueryEscape(confirm.ReturnTo)
				}
				response.TemporaryRedirect(ctx, h.hosts.IDURL(target))
				return
			}
			switch {
			case errors.Is(err, authModel.ErrAuthGoogleNotRegistered.Err()):
				h.googleErrorRedirect(ctx, "/sign-up/", "not_registered", redirect)
			case errors.Is(err, authModel.ErrAuthGoogleOtherLinked.Err()):
				h.googleErrorRedirect(ctx, "/sign-in/", "other_google", redirect)
			case errors.Is(err, authModel.ErrAuthAccountBlocked.Err()):
				h.googleErrorRedirect(ctx, "/sign-in/", "blocked", redirect)
			default:
				logGoogleFailure("sign-in", err)
				h.googleErrorRedirect(ctx, "/sign-in/", "failed", redirect)
			}
			return
		}
		h.startSession(ctx, cookie)
		response.TemporaryRedirect(ctx, redirect)
	}
}

// googleLink godoc
// @Summary  Begin linking Google to the authenticated account (the owner is confirmed first)
// @Tags     auth
// @Accept   json
// @Param    body  body  reauthRequest  false  "optional: the password of an account without a second factor"
// @Produce  json
// @Success  200  {object}  response.Response{data=googleLinkResponse}
// @Failure  400  {object}  response.Response
// @Failure  401  {object}  response.Response
// @Router   /auth/google/link [post]
// googleLink confirms the owner, then returns the Google consent URL to navigate to; the link itself
// is made by the OAuth callback.
func (h *Handler) googleLink(ctx *gin.Context) {
	// RequirePermission(rbac.PermSelf) on this route guarantees an authenticated caller.
	claims, _ := rbac.CurrentUserSessionFromContext(ctx.Request.Context())
	req, ok := bindReauth(ctx)
	if !ok {
		return
	}
	url, state, err := h.useCase.StartGoogleLink(ctx.Request.Context(), claims.UserID, req.CurrentPassword)
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	// The session cookie is SameSite=Strict and will NOT be sent on the
	// cross-site top-level navigation that Google redirects back to. Stash it
	// now (this request is same-site) in a short-lived Lax cookie so the
	// callback can read it.
	sessVal, _ := ctx.Cookie(authModel.SessionCookie)
	ctx.SetSameSite(http.SameSiteLaxMode)
	ctx.SetCookie(oauthIntentCookie, "link", h.oauthCookieMaxAge, oauthCookiePath, "", true, true)
	ctx.SetCookie(oauthStateCookie, state, h.oauthCookieMaxAge, oauthCookiePath, "", true, true)
	ctx.SetCookie(oauthLinkSessionCookie, sessVal, h.oauthCookieMaxAge, oauthCookiePath, "", true, true)
	response.AbortWithData(ctx, googleLinkResponse{URL: url})
}

// googleLinkResponse is the Google consent URL the client navigates to.
type googleLinkResponse struct {
	URL string `json:"Url"`
}

// unlinkGoogle godoc
// @Summary  Unlink Google from the authenticated user's account
// @Tags     auth
// @Accept   json
// @Param    body  body  reauthRequest  false  "optional: the password of an account without a second factor"
// @Produce  json
// @Success  200
// @Failure  400  {object}  response.Response
// @Failure  401  {object}  response.Response
// @Router   /auth/google/link [delete]
func (h *Handler) unlinkGoogle(ctx *gin.Context) {
	// RequirePermission(rbac.PermSelf) on this route guarantees userID is present.
	claims, _ := rbac.CurrentUserSessionFromContext(ctx.Request.Context())
	userID := claims.UserID
	req, ok := bindReauth(ctx)
	if !ok {
		return
	}
	if err := h.useCase.UnlinkGoogle(ctx.Request.Context(), userID, req.CurrentPassword); err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	response.AbortWithSuccess(ctx)
}

// setupURL builds the absolute id-frontend setup link, with optional return_to
// and error query params.
func (h *Handler) setupURL(setupToken, returnTo, errCode string) string {
	u := h.hosts.IDURL("/setup/?token=" + url.QueryEscape(setupToken))
	if errCode != "" {
		u += "&error=" + url.QueryEscape(errCode)
	}
	if returnTo != "" {
		u += "&return_to=" + url.QueryEscape(returnTo)
	}
	return u
}

// logGoogleFailure writes down why a return from Google failed: the page only says that it did, and a wrong client
// secret or an unreachable Google is for the operator to see.
func logGoogleFailure(intent string, err error) {
	log.Warn().Err(err).Str("intent", intent).Msg("Google sign-in failed")
}

// googleErrorRedirect sends the browser (googleCallback is a top-level navigation)
// to the id frontend auth UI with a google_error code, instead of rendering raw
// JSON. Portless https, on ID_HOST.
func (h *Handler) googleErrorRedirect(ctx *gin.Context, path, code, returnTo string) {
	u := h.hosts.IDURL(path + "?google_error=" + url.QueryEscape(code))
	if returnTo != "" {
		u += "&return_to=" + url.QueryEscape(returnTo)
	}
	response.TemporaryRedirect(ctx, u)
}
