package protection

import (
	"context"
	"errors"
	"regexp"

	"net/http"
	"strings"
	"sync"
	"time"

	recaptcha "cloud.google.com/go/recaptchaenterprise/v2/apiv1"
	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"
	"github.com/rs/zerolog/log"

	"github.com/cybericebox/platform/backend/internal/authz/guard"
	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/config"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/audit"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/clientaddr"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	authModel "github.com/cybericebox/platform/backend/internal/model/auth"
	"github.com/cybericebox/platform/backend/internal/model/clientip"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	secondFactorModel "github.com/cybericebox/platform/backend/internal/model/secondFactor"
	adminAuditUseCase "github.com/cybericebox/platform/backend/internal/useCase/adminAudit"
	authUseCase "github.com/cybericebox/platform/backend/internal/useCase/auth"
	appErr "github.com/cybericebox/platform/backend/pkg/err"
)

// IUseCase is the auth port the middleware depends on.
type IUseCase interface {
	// OpenSession decrypts the cookie, checks its expiry and the revocation set; it never touches the database.
	OpenSession(cookieValue string) (authUseCase.SessionPass, error)
	// LoadCaller is the one query of a request: the caller's global role and blocked flag.
	LoadCaller(ctx context.Context, pass authUseCase.SessionPass) (authModel.AuthClaims, error)
	// ReissueCookie returns a new cookie once 1% of the idle TTL has passed since this one was issued.
	ReissueCookie(pass authUseCase.SessionPass) (string, bool)
	// SessionAlive reports whether the session of a request that passed still counts: not revoked, not past its end.
	SessionAlive(pass authUseCase.SessionPass) bool
	SignOut(ctx context.Context, sessionID uuid.UUID) error
	RecordAdminAction(ctx context.Context, entry adminAuditUseCase.Entry) error
	// SnapshotTargets reads the names of what an audited request is about to change.
	SnapshotTargets(ctx context.Context, route, target string) []adminAuditUseCase.StoredTarget
	// StepUpState is the last step-up of a session (RequireStepUp); read only on the routes that need one.
	StepUpState(ctx context.Context, sessionID uuid.UUID) (secondFactorModel.StepUp, error)
}

// Limiter is the general request limiter; the gate asks it once the caller is known. A request without
// identity is counted in public when the route serves callers without a session, in closed when it needs one.
type Limiter interface {
	CheckUser(ctx *gin.Context, userID uuid.UUID) bool
	CheckAnonymous(ctx *gin.Context, public bool) bool
}

type Protection struct {
	limiter   Limiter
	useCase   IUseCase
	hosts     config.HostsConfig
	ttl       time.Duration
	recaptcha config.RecaptchaConfig
	captcha   CaptchaVerifier
	// streamRecheck is how often an open stream of an event-only session is checked again.
	streamRecheck time.Duration
	// stepUpRequired is AUTHZ_STEP_UP_REQUIRED: off, RequireStepUp lets every request through.
	stepUpRequired bool
	// rights reads the grants the admission of a route asks for (nil: no listed route opens); factors says who has a
	// second factor.
	rights  RightsStore
	factors rights.Factors
	// guard builds the caller the use cases ask about; nil: no caller is put on the context.
	guard *guard.Guard

	recaptchaMu     sync.Mutex
	recaptchaClient *recaptcha.Client
}

type Dependencies struct {
	UseCase IUseCase
	Config  config.AuthConfig
	// Limiter counts every gated request in the caller's bucket; nil limits nothing.
	Limiter Limiter
	// Captcha overrides the verifier chosen by Config.Captcha.Provider (tests).
	Captcha CaptchaVerifier
	// StreamRecheck is how often an open stream of an event-only session is checked again; zero: 15 seconds.
	StreamRecheck time.Duration
	// Rights reads the grants the routes ask for; nil opens no route that asks for a right.
	Rights RightsStore
	// Factors says who has a second factor; nil: nobody.
	Factors rights.Factors
	// Access puts on the context of every gated request who calls (nil: nothing).
	Access *guard.Guard
}

func New(deps Dependencies) *Protection {
	p := &Protection{
		limiter:   deps.Limiter,
		useCase:   deps.UseCase,
		hosts:     deps.Config.Hosts,
		ttl:       cookieLifetime(deps.Config),
		recaptcha: deps.Config.Recaptcha,

		stepUpRequired: deps.Config.Authz.StepUpRequired,
		rights:         deps.Rights,
		factors:        deps.Factors,
		guard:          deps.Access,
	}
	if p.streamRecheck = deps.StreamRecheck; p.streamRecheck <= 0 {
		p.streamRecheck = defaultStreamRecheck
	}
	p.captcha = deps.Captcha
	if p.captcha == nil {
		p.captcha = p.newCaptchaVerifier(deps.Config)
	}
	return p
}

// cookieLifetime is how long the browser keeps the session cookie: the idle TTL, which every re-issue starts
// again (the expiry inside the cookie is what the server enforces).
func cookieLifetime(cfg config.AuthConfig) time.Duration {
	return cfg.SessionIdleTTL
}

// RequireAPIHost answers 421 Misdirected Request, with an empty body, to any request whose Host is not exactly
// API_HOST (case-insensitive, port ignored). An HTTP/2 browser connection opened for api.<domain> is reused for
// every host the wildcard certificate covers (RFC 9113 §9.1.1): the event site of a phone that visited the
// admin panel lands here. A 421 makes the browser retry on a fresh connection, which the edge routes by SNI
// to the right backend. The route /api/health answers under any Host (probes), and the check runs before
// CORS and every limiter, so a misdirected request costs nothing.
func (p *Protection) RequireAPIHost(ctx *gin.Context) {
	if ctx.Request.URL.Path != "/api/health" && !strings.EqualFold(hostWithoutPort(ctx.Request.Host), p.hosts.API) {
		ctx.AbortWithStatus(http.StatusMisdirectedRequest)
		return
	}
	ctx.Next()
}

// RequirePermission is the sign-in gate of a route: required says only whether an anonymous caller may pass (a
// public-optional permission) and names the line of the admin audit. What a signed-in caller may do on the route is
// its rights (admit), asked here or in Route.
func (p *Protection) RequirePermission(required rbac.Permission) gin.HandlerFunc {
	silentAuthCheck := required.RequireAuthentication() == false
	return func(ctx *gin.Context) {
		if !p.authenticate(ctx, silentAuthCheck) {
			// authenticate already aborted (hard-401 case, or the limiter) — the
			// deferred global error handler will write the response; don't
			// let the permission check below run and race it with a 403.
			return
		}

		p.withChecker(ctx)
		// A route that declares itself with this gate is admitted here; a route behind a group gate, in Route.
		if decl, ok := DeclFromContext(ctx); ok && !p.admit(ctx, decl) {
			// A refused administrative action by a signed-in user is worth a line too (probing shows up as a run
			// of 403s).
			p.recordAudit(ctx, required, http.StatusForbidden, nil)
			return
		}
		// Read before the handler: a delete leaves nothing to name afterwards.
		var known []adminAuditUseCase.StoredTarget
		if ctx.Request.Method != http.MethodGet && ctx.Request.Method != http.MethodHead && isAuditedAction(required, ctx) {
			known = p.useCase.SnapshotTargets(ctx.Request.Context(), ctx.FullPath(), routeTarget(ctx))
		}
		stop := p.guardEventStream(ctx)
		defer stop()
		ctx.Next()
		p.recordAudit(ctx, required, response.FinalStatus(ctx), known)
	}
}

// RequireStepUp gates a grant, role, group or owner change (access-control design §6.6): the session must have been
// confirmed (POST /api/auth/step-up) within maxAge, else the answer is 401 with the step-up code
// (secondFactorModel.ErrStepUpRequired), and the client confirms and repeats the request. It is not a dead session: the
// cookie stays and no sign-in URL is advertised. With requireFactor the step-up must have been made with a second
// factor (a passkey or an authenticator app): a password, a recent sign-in or a recovery code never pass (granting a
// role that holds *, §6.6). It goes after RequirePermission, which puts the session in the context. With
// AUTHZ_STEP_UP_REQUIRED off it lets every request through and reads nothing.
func (p *Protection) RequireStepUp(maxAge time.Duration, requireFactor bool) gin.HandlerFunc {
	return func(ctx *gin.Context) {
		if p.stepUp(ctx, maxAge, requireFactor) {
			ctx.Next()
		}
	}
}

// stepUp reports whether the session was confirmed recently enough; if not, it has answered the request.
func (p *Protection) stepUp(ctx *gin.Context, maxAge time.Duration, requireFactor bool) bool {
	if err := p.checkStepUp(ctx.Request.Context(), maxAge, requireFactor); err != nil {
		response.AbortWithError(ctx, err)
		return false
	}
	return true
}

// checkStepUp is the confirmation of the session of the context: nil, or why it does not count.
func (p *Protection) checkStepUp(ctx context.Context, maxAge time.Duration, requireFactor bool) error {
	if !p.stepUpRequired {
		return nil
	}
	claims, ok := rbac.CurrentUserSessionFromContext(ctx)
	if !ok || claims.SessionID == uuid.Nil {
		return secondFactorModel.ErrStepUpRequired.Err()
	}
	s, err := p.useCase.StepUpState(ctx, claims.SessionID)
	if err != nil {
		return err
	}
	if !s.Fresh(time.Now(), maxAge) || (requireFactor && !s.Method.IsSecondFactor()) {
		return secondFactorModel.ErrStepUpRequired.Err()
	}
	return nil
}

// auditRecordTimeout bounds writing one audit entry, detached from the request.
const auditRecordTimeout = 10 * time.Second

// recordAudit writes the audit entry of an administrative action with the
// status the client actually gets (a handler's error is only written by the
// outer error handler, after this middleware returns).
func (p *Protection) recordAudit(
	ctx *gin.Context,
	required rbac.Permission,
	status int,
	known []adminAuditUseCase.StoredTarget,
) {
	if !isAuditedAction(required, ctx) || audit.Skipped(ctx) {
		return
	}
	claims, ok := rbac.CurrentUserSessionFromContext(ctx.Request.Context())
	if !ok {
		return
	}
	target := audit.Target(ctx)
	if target == "" {
		target = routeTarget(ctx)
	}
	target = strings.TrimSpace(strings.Join(append([]string{target}, audit.Created(ctx)...), " "))
	// The record must outlive a client that went away (or a deadline that cut the request): the action happened.
	auditCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx.Request.Context()), auditRecordTimeout)
	defer cancel()
	if err := p.useCase.RecordAdminAction(auditCtx, adminAuditUseCase.Entry{
		ActorID: claims.UserID, Permission: audit.Permission(ctx, required), Method: ctx.Request.Method,
		Route: ctx.FullPath(), ResponseStatus: status, Target: target, Known: known, Changes: audit.Changes(ctx),
		IP: clientip.Public(clientaddr.FromRequest(ctx.Request)),
	}); err != nil {
		log.Warn().Err(err).Str("route", ctx.FullPath()).Msg("Failed to record admin audit action")
	}
}

// readOnlyActions are the last segments of POST routes that change nothing (previews, counting an audience,
// checks, lookups): they are POST only because their input does not fit in a URL. A new route of this sort uses one
// of these names.
var readOnlyActions = map[string]bool{
	"preview": true, "audience-count": true, "check": true, "answer-check": true, "run-checks": true,
	"lookup": true, "missing": true, "repositories": true,
}

// isAuditedAction decides what the admin audit log records:
//   - every write (not GET/HEAD/OPTIONS) under a real permission, except a
//     user's own inbox settings (notifications.self);
//   - PermSelf writes only where PermSelf stands for staff work: the event
//     manage area and the exercise catalog (the plain self-service writes —
//     profile, sessions, flag submissions — are not administration), plus a user's own passkeys, authenticator
//     app and recovery codes: adding and removing a sign-in method or a factor is an account-security event worth a line;
//   - GET exports (CSV/ZIP of people and results), which move PII out.
//
// A POST that only reads (readOnlyActions) is never an entry, whatever its permission.
func isAuditedAction(required rbac.Permission, ctx *gin.Context) bool {
	path := ctx.FullPath()
	switch ctx.Request.Method {
	case http.MethodGet, http.MethodHead:
		return strings.Contains(path, "/export")
	case http.MethodOptions:
		return false
	case http.MethodPost:
		if readOnlyActions[path[strings.LastIndex(path, "/")+1:]] {
			return false
		}
	}
	if required == rbac.PermNotificationsSelf {
		return false
	}
	return required != rbac.PermSelf ||
		strings.Contains(path, "/manage/") ||
		strings.Contains(path, "/exercises") ||
		strings.Contains(path, "/auth/passkeys") ||
		strings.Contains(path, "/auth/totp") ||
		strings.Contains(path, "/auth/recovery-codes")
}

// routeTarget names the objects a request addressed from its route ids
// (UUID-valued params named like ids), for handlers that did not say.
// Never request bodies or query strings.
func routeTarget(ctx *gin.Context) string {
	var parts []string
	for _, param := range ctx.Params {
		// A role is addressed by its key, not by an id.
		if param.Key == "key" && strings.Contains(ctx.FullPath(), "/roles/:key") {
			parts = append(parts, "role:"+param.Value)
			continue
		}
		if !strings.HasSuffix(strings.ToLower(param.Key), "id") {
			continue
		}
		if _, err := uuid.FromString(param.Value); err != nil {
			continue
		}
		parts = append(parts, param.Key+":"+param.Value)
	}
	return strings.Join(parts, " ")
}

// signInURL is the identity app's sign-in page URL (ID_HOST/sign-in).
func (p *Protection) signInURL() string {
	return p.hosts.IDURL(SignInPath)
}

// authenticate resolves the caller of a request in the order of the session spec, so a dead cookie costs no
// database work and a flood of a user's requests stops before the first query:
//
//  1. decrypt the cookie and check its expiry; 2. look the session up in the in-memory revocation set (garbage,
//     expired or revoked: 401, no database); 3. the per-user rate limit; 4. one query for the caller's role and
//     blocked flag.
//
// A request without identity (no cookie, or one that does not open) is counted in the anonymous bucket of
// the route: public on a silent route, closed (before the 401) on any other.
//
// On success it injects the identity into the request context and re-issues the cookie when due. silent controls
// the failure behavior: false (the permission requires authentication) aborts with the error's own status and the
// X-Sign-In-URL header so the client can redirect; true (the permission is public-optional) lets the request
// continue as an anonymous one when the cookie is dead (a busy database or a stale revocation list still
// aborts with its 503). It reports false when the request was aborted.
func (p *Protection) authenticate(ctx *gin.Context, silent bool) bool {
	if p.guard != nil {
		ctx.Request = ctx.Request.WithContext(guard.With(ctx.Request.Context(), p.guard.Anonymous()))
	}
	cookie := getCookie(ctx, authModel.SessionCookie)
	if cookie == "" {
		// A hint left behind by a session that is gone (cookie expired, other browser profile) must not outlive it.
		if getCookie(ctx, SignedInHintCookie) != "" {
			p.clearSignedInHint(ctx)
		}
		if !p.countAnonymous(ctx, silent) {
			return false
		}
		if silent {
			return true
		}
		return p.refuse(ctx, authModel.ErrAuthMissingSessionCookie.Err())
	}
	pass, err := p.useCase.OpenSession(cookie)
	if err != nil {
		if !silent && !p.countAnonymous(ctx, false) {
			return false
		}
		return p.failed(ctx, err, silent)
	}
	if p.limiter != nil && !p.limiter.CheckUser(ctx, pass.Ticket.UserID) {
		return false
	}
	claims, err := p.useCase.LoadCaller(ctx.Request.Context(), pass)
	if err != nil {
		if silent && isUnauthorized(err) {
			return p.failedSilently(ctx, err)
		}
		return p.failed(ctx, err, false)
	}
	// An event-only session: default deny. Outside its routes a public page is served as to an anonymous visitor;
	// any other route refuses. The cookie stays: it still works on the event.
	if claims.EventID != uuid.Nil && !p.eventSessionAdmits(ctx, claims) {
		own := p.onEventSite(ctx.GetHeader("Origin"), claims)
		refusal := authModel.ErrAuthEventSessionElsewhere.Err()
		switch {
		case own && claims.EventStepPending:
			refusal = authModel.ErrAuthEventSessionStep.Err()
		case own:
			refusal = authModel.ErrAuthEventSessionRoute.Err()
		}
		if silent {
			return p.failedSilently(ctx, refusal)
		}
		return p.refuse(ctx, refusal)
	}
	ctx.Request = ctx.Request.WithContext(rbac.ContextWithCurrentUserSession(ctx.Request.Context(), claims))
	p.withCaller(ctx, claims, pass)
	if value, ok := p.useCase.ReissueCookie(pass); ok {
		setCookie(ctx, authModel.SessionCookie, value, http.SameSiteStrictMode, p.ttl)
		// The hint tells the other sites that somebody is signed in; an event-only session does not work there.
		if claims.EventID == uuid.Nil {
			p.setSignedInHint(ctx)
		}
	}
	return true
}

// withCaller names the signed-in person as the caller of the use cases. Whether the session still counts is asked again
// with each question, so a connection that stays open stops answering once it is signed out or reaches its end; the
// expiry of the cookie it started with does not end it, the cookie of an active person is re-issued meanwhile.
func (p *Protection) withCaller(ctx *gin.Context, claims authModel.AuthClaims, pass authUseCase.SessionPass) {
	if p.guard == nil {
		return
	}
	alive := func() bool { return p.useCase.SessionAlive(pass) }
	caller := p.guard.Person(claims.UserID, guard.ViaSite, alive)
	if claims.EventID != uuid.Nil {
		caller = p.guard.EventSession(claims.UserID, claims.EventID, alive)
	}
	ctx.Request = ctx.Request.WithContext(guard.With(ctx.Request.Context(), caller))
}

// SessionKey names the caller's session for the in-flight limiter when the session cookie opens (decrypt,
// expiry, revocation; never the database). Without a cookie, or with one that does not open, the request is
// anonymous.
func (p *Protection) SessionKey(ctx *gin.Context) (string, bool) {
	cookie := getCookie(ctx, authModel.SessionCookie)
	if cookie == "" {
		return "", false
	}
	pass, err := p.useCase.OpenSession(cookie)
	if err != nil {
		return "", false
	}
	return pass.Ticket.SessionID.String(), true
}

// countAnonymous counts a request without identity in the public (a silent route) or the closed anonymous
// bucket.
func (p *Protection) countAnonymous(ctx *gin.Context, public bool) bool {
	return p.limiter == nil || p.limiter.CheckAnonymous(ctx, public)
}

// failed handles a cookie that did not pass: a dead cookie is cleared; on a silent route a dead cookie goes
// on anonymous, any other aborts with the error. A failure that is not about the cookie (the revocation list
// is stale, the database is busy) aborts on a silent route too: the caller may be signed in, and the
// retryable 503 is better than a 200 with the anonymous view.
func (p *Protection) failed(ctx *gin.Context, err error, silent bool) bool {
	unauthorized := isUnauthorized(err)
	if unauthorized {
		p.clearSessionCookie(ctx)
	}
	if silent && unauthorized {
		return p.failedSilently(ctx, err)
	}
	return p.refuse(ctx, err)
}

func (p *Protection) failedSilently(ctx *gin.Context, err error) bool {
	log.Debug().Err(err).Caller().Msg("Silent auth check failed")
	return p.countAnonymous(ctx, true)
}

// refuse aborts the request with err, advertising the sign-in URL on a 401 so the client can redirect without
// computing the address itself.
func (p *Protection) refuse(ctx *gin.Context, err error) bool {
	if isUnauthorized(err) {
		ctx.Header(SignInURLHeader, p.signInURL())
	}
	response.AbortWithError(ctx, err)
	return false
}

func isUnauthorized(err error) bool {
	var classified appErr.Error
	return errors.As(err, &classified) && classified.StatusCode().HTTPCode() == http.StatusUnauthorized
}

// ── cookie helpers ─────────────────────────────────────────────────────────

// Authenticate sets the platform session cookie. SameSite=Strict: every
// frontend origin is same-site with api.<domain>, so Strict cookies are sent
// on ordinary same-site fetches/navigations; the one case they are withheld —
// Google's cross-site redirect back — is handled by the OAuth link flow's own
// short-lived stash cookie (see handler/auth/google.go).
func (p *Protection) Authenticate(ctx *gin.Context, value string) {
	setCookie(ctx, authModel.SessionCookie, value, http.SameSiteStrictMode, p.ttl)
	p.setSignedInHint(ctx)
}

func (p *Protection) clearSessionCookie(ctx *gin.Context) {
	clearCookie(ctx, authModel.SessionCookie, http.SameSiteStrictMode)
	p.clearSignedInHint(ctx)
}

// SignedInHintCookie tells the landing page (a static site that cannot read the session) that a session exists, so
// it can show "My profile" instead of "Sign in". It carries no personal data and grants nothing: the value is
// always "1", it lives on the platform's parent domain like the theme and consent cookies, is readable by
// scripts (not HttpOnly), and lasts as long as the session cookie. The backend sets it with every sign-in and
// removes it with the session cookie.
const SignedInHintCookie = "cib_signed_in"

// ConsentCookie is the cookie of the consent banner: `analytics:granted|denied,functional:granted|denied`, set by the
// frontends on the parent domain. The sign-in hint and the remembered sign-in address are functional cookies: they are
// set only while it grants the functional category.
const ConsentCookie = "cib_consent"

var functionalConsent = regexp.MustCompile(`\bfunctional:granted\b`)

// HasFunctionalConsent: the request carries a consent cookie that grants the functional category. An absent cookie, an
// old-format value without the functional token and `functional:denied` are no consent.
func HasFunctionalConsent(ctx *gin.Context) bool {
	return functionalConsent.MatchString(getCookie(ctx, ConsentCookie))
}

// setSignedInHint sets the hint when functional consent is granted; without it the hint is not set, and one left from
// before the consent was withdrawn is removed.
func (p *Protection) setSignedInHint(ctx *gin.Context) {
	if !HasFunctionalConsent(ctx) {
		if getCookie(ctx, SignedInHintCookie) != "" {
			p.clearSignedInHint(ctx)
		}
		return
	}
	ctx.SetSameSite(http.SameSiteLaxMode)
	ctx.SetCookie(SignedInHintCookie, "1", int(p.ttl.Seconds()), "/", p.hosts.Root, true, false)
}

func (p *Protection) clearSignedInHint(ctx *gin.Context) {
	ctx.SetSameSite(http.SameSiteLaxMode)
	ctx.SetCookie(SignedInHintCookie, "", -1, "/", p.hosts.Root, true, false)
}

// AuthenticateEventSession sets the cookie of a session limited to one event. It replaces whatever session the
// browser had on the API host, and it drops the signed-in hint: the other sites do not take this session.
func (p *Protection) AuthenticateEventSession(ctx *gin.Context, value string) {
	setCookie(ctx, authModel.SessionCookie, value, http.SameSiteStrictMode, p.ttl)
	p.clearSignedInHint(ctx)
}

// DeAuthenticate clears the session cookie and deletes the session. Reads the
// session id from the request context (populated by checkAuthentication, via
// RequirePermission) to delete the session.
func (p *Protection) DeAuthenticate(ctx *gin.Context) {
	if authSession, ok := rbac.CurrentUserSessionFromContext(ctx.Request.Context()); ok {
		if err := p.useCase.SignOut(ctx.Request.Context(), authSession.SessionID); err != nil {
			log.Warn().Err(err).Caller().Msg("Failed to sign out session")
		}
	}
	p.clearSessionCookie(ctx)
	response.AbortWithSuccess(ctx)
}

// helpers

func hostWithoutPort(host string) string {
	if i := strings.IndexByte(host, ':'); i >= 0 {
		return host[:i]
	}
	return host
}

func getCookie(ctx *gin.Context, name string) string {
	value, err := ctx.Cookie(name)
	if err != nil || value == "" {
		return ""
	}
	return value
}

func setCookie(ctx *gin.Context, name, value string, sameSite http.SameSite, ttl time.Duration) {
	ctx.SetSameSite(sameSite)
	ctx.SetCookie(name, value, int(ttl.Seconds()), "/", "", true, true)
}

func clearCookie(ctx *gin.Context, name string, sameSite http.SameSite) {
	ctx.SetSameSite(sameSite)
	ctx.SetCookie(name, "", -1, "/", "", true, true)
}
