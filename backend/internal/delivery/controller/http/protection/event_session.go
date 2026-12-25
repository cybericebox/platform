package protection

import (
	"context"
	"net/url"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	authModel "github.com/cybericebox/platform/backend/internal/model/auth"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	siteModel "github.com/cybericebox/platform/backend/internal/model/site"
)

// A session limited to one event (sign-in with an entry code) is let through on the routes listed here and on no
// other: a new route is closed to it until it is added. The handler package lists every mounted route with its rule
// (testdata/routes.event-session), so adding one is a reviewed change.

type eventSessionRule uint8

const (
	// eventSessionRefused: every route that is not listed.
	eventSessionRefused eventSessionRule = iota
	// eventSessionTenant: the Origin is the site of the session's event.
	eventSessionTenant
	// eventSessionPath: the path parameter :id is the session's event; an Origin, when the browser sends one, is
	// its site (a download link sends none).
	eventSessionPath
	// eventSessionSite: the Origin is the event's site and the query names no other site or event.
	eventSessionSite
	// eventSessionAny: from anywhere.
	eventSessionAny
)

func (r eventSessionRule) String() string {
	return [...]string{"refused", "tenant", "event", "site", "any"}[r]
}

// eventSessionRoutes are keyed "METHOD template" (gin FullPath).
var eventSessionRoutes = map[string]eventSessionRule{
	// The participant routes of the event site: the Origin names the event.
	"GET /api/events/self/public-info":             eventSessionTenant,
	"GET /api/events/self/info":                    eventSessionTenant,
	"GET /api/events/self/participant-info":        eventSessionTenant,
	"GET /api/events/self/join/info":               eventSessionTenant,
	"POST /api/events/self/join":                   eventSessionTenant,
	"POST /api/events/self/join/invitation/accept": eventSessionTenant,
	"POST /api/events/self/invitation/accept":      eventSessionTenant,
	"POST /api/events/self/invitation/decline":     eventSessionTenant,
	"PUT /api/events/self/pseudonym":               eventSessionTenant,
	"GET /api/events/self/participant-form":        eventSessionTenant,
	"POST /api/events/self/participant-form":       eventSessionTenant,
	"GET /api/events/self/team-fields":             eventSessionTenant,
	"GET /api/events/self/participant-answers":     eventSessionTenant,
	"PUT /api/events/self/participant-answers":     eventSessionTenant,
	"POST /api/events/self/answer-files":           eventSessionTenant,
	"GET /api/events/self/answer-files/:fileID":    eventSessionTenant,
	"POST /api/events/self/render-grant":           eventSessionTenant,
	// The routes that name the event in the path: the team and everything a team does.
	"POST /api/events/:id/teams":                                              eventSessionPath,
	"POST /api/events/:id/teams/join":                                         eventSessionPath,
	"GET /api/events/:id/teams/mine":                                          eventSessionPath,
	"GET /api/events/:id/teams/mine/members":                                  eventSessionPath,
	"POST /api/events/:id/teams/mine/leave":                                   eventSessionPath,
	"POST /api/events/:id/teams/mine/form":                                    eventSessionPath,
	"PUT /api/events/:id/teams/:teamID":                                       eventSessionPath,
	"PUT /api/events/:id/teams/:teamID/fields":                                eventSessionPath,
	"POST /api/events/:id/teams/:teamID/join-code":                            eventSessionPath,
	"POST /api/events/:id/teams/:teamID/captain":                              eventSessionPath,
	"POST /api/events/:id/teams/:teamID/members/:userID/kick":                 eventSessionPath,
	"DELETE /api/events/:id/teams/:teamID":                                    eventSessionPath,
	"POST /api/events/:id/teams/challenges/:challengeID/submit":               eventSessionPath,
	"POST /api/events/:id/teams/challenges/:challengeID/read":                 eventSessionPath,
	"POST /api/events/:id/teams/challenges/:challengeID/hints/:hintID/unlock": eventSessionPath,
	"POST /api/events/:id/teams/fairplay/reports":                             eventSessionPath,
	"GET /api/events/:id/teams/fairplay/reports":                              eventSessionPath,
	"GET /api/events/:id/teams/challenges/mine":                               eventSessionPath,
	"GET /api/events/:id/teams/exercises/:exerciseID/cover":                   eventSessionPath,
	"GET /api/events/:id/teams/exercises/:exerciseID/files/:fileID":           eventSessionPath,
	"GET /api/events/:id/teams/challenges/:challengeID/files/:fileID":         eventSessionPath,
	"GET /api/events/:id/teams/challenges/:challengeID/media/:fileID":         eventSessionPath,
	"POST /api/events/:id/teams/challenges/:challengeID/open":                 eventSessionPath,
	"POST /api/events/:id/teams/challenges/:challengeID/run-checks":           eventSessionPath,
	"GET /api/events/:id/teams/challenges/:challengeID/solves":                eventSessionPath,
	"GET /api/events/:id/teams/challenges/:challengeID/attempts":              eventSessionPath,
	"GET /api/events/:id/teams/challenges/:challengeID/lab":                   eventSessionPath,
	"POST /api/events/:id/teams/challenges/:challengeID/lab/link":             eventSessionPath,
	"GET /api/events/:id/teams/labs/:labID":                                   eventSessionPath,
	"POST /api/events/:id/teams/labs/:labID/stop":                             eventSessionPath,
	"POST /api/events/:id/teams/labs/:labID/restart":                          eventSessionPath,
	"GET /api/events/:id/teams/labs/stand":                                    eventSessionPath,
	"GET /api/events/:id/teams/labs/vpn":                                      eventSessionPath,
	"GET /api/events/:id/teams/labs/vpn/status":                               eventSessionPath,
	// The event's own pages, results, forms and live run.
	"GET /api/events/:id/results":                              eventSessionPath,
	"GET /api/events/:id/results/changes":                      eventSessionPath,
	"GET /api/events/:id/results/live":                         eventSessionPath,
	"GET /api/events/:id/results/screen":                       eventSessionPath,
	"GET /api/events/:id/results/team":                         eventSessionPath,
	"GET /api/events/:id/results/participation":                eventSessionPath,
	"GET /api/events/:id/content/pages":                        eventSessionPath,
	"GET /api/events/:id/content/pages/:slug":                  eventSessionPath,
	"GET /api/events/:id/content/pages/:slug/results/:blockID": eventSessionPath,
	"GET /api/events/:id/content-images/:fileID":               eventSessionPath,
	"GET /api/events/:id/run/live":                             eventSessionPath,
	"POST /api/events/:id/pages/:slug/confirm":                 eventSessionPath,
	"GET /api/events/:id/forms/pending":                        eventSessionPath,
	"GET /api/events/:id/forms/:formID":                        eventSessionPath,
	"POST /api/events/:id/forms/:formID/response":              eventSessionPath,
	// The header of the event site: its pulse, banners and inbox.
	"GET /api/notifications/pulse":                 eventSessionSite,
	"GET /api/notifications/banners":               eventSessionSite,
	"PATCH /api/notifications/banners/:id/dismiss": eventSessionSite,
	"GET /api/notifications/inbox":                 eventSessionSite,
	"PATCH /api/notifications/inbox/read-all":      eventSessionSite,
	"PATCH /api/notifications/inbox/:id/read":      eventSessionSite,
	// Who is signed in (without the account's address), and signing out.
	// The step of an unfinished account: its name and the documents.
	"GET /api/events/self/profile-step":  eventSessionTenant,
	"POST /api/events/self/profile-step": eventSessionTenant,
	"GET /api/auth/me":                   eventSessionTenant,
	"POST /api/auth/sign-out":            eventSessionAny,
}

// eventStepRoutes are the only routes of an event-only session whose unfinished account still has to give its name and
// accept the documents.
var eventStepRoutes = map[string]bool{
	"GET /api/events/self/profile-step":  true,
	"POST /api/events/self/profile-step": true,
	"POST /api/auth/sign-out":            true,
}

// EventStepRoutes are the routes of eventStepRoutes.
func EventStepRoutes() []string {
	out := make([]string, 0, len(eventStepRoutes))
	for route := range eventStepRoutes {
		out = append(out, route)
	}
	return out
}

// EventSessionRoute names the rule of a route for an event-only session.
func EventSessionRoute(method, template string) string {
	return eventSessionRoutes[method+" "+template].String()
}

// EventSessionRoutes are the "METHOD template" keys an event-only session may reach.
func EventSessionRoutes() []string {
	out := make([]string, 0, len(eventSessionRoutes))
	for route := range eventSessionRoutes {
		out = append(out, route)
	}
	return out
}

// onEventSite reports whether the request comes from the site of the session's event.
func (p *Protection) onEventSite(origin string, claims authModel.AuthClaims) bool {
	parsed, err := url.Parse(origin)
	if err != nil {
		return false
	}
	tag, ok := p.hosts.EventTag(strings.ToLower(parsed.Hostname()))
	return ok && tag == claims.EventTag
}

// An open stream passes the gate only once, so an event-only session is checked again while it lasts: revoked, over,
// switched off or removed from the event, the stream ends and the reconnect is refused.
var eventSessionStreams = map[string]bool{
	"GET /api/events/:id/run/live":     true,
	"GET /api/events/:id/results/live": true,
}

const defaultStreamRecheck = 15 * time.Second

// EventSessionStreams are the routes of eventSessionStreams.
func EventSessionStreams() []string {
	out := make([]string, 0, len(eventSessionStreams))
	for route := range eventSessionStreams {
		out = append(out, route)
	}
	return out
}

// guardEventStream cancels the request's context when its event-only session stops being valid. The returned stop
// must be called when the handler is done; it waits for the watcher.
func (p *Protection) guardEventStream(ctx *gin.Context) (stop func()) {
	claims, ok := rbac.CurrentUserSessionFromContext(ctx.Request.Context())
	if !ok || claims.EventID == uuid.Nil || !eventSessionStreams[ctx.Request.Method+" "+ctx.FullPath()] {
		return func() {}
	}
	cookie := getCookie(ctx, authModel.SessionCookie)
	streamCtx, cancel := context.WithCancel(ctx.Request.Context())
	ctx.Request = ctx.Request.WithContext(streamCtx)
	done := make(chan struct{})
	go func() {
		defer close(done)
		ticker := time.NewTicker(p.streamRecheck)
		defer ticker.Stop()
		for {
			select {
			case <-streamCtx.Done():
				return
			case <-ticker.C:
				pass, err := p.useCase.OpenSession(cookie)
				if err == nil {
					_, err = p.useCase.LoadCaller(streamCtx, pass)
				}
				if err != nil {
					cancel()
					return
				}
			}
		}
	}()
	return func() {
		cancel()
		<-done
	}
}

// eventSessionAdmits reports whether an event-only session may use the route of this request.
func (p *Protection) eventSessionAdmits(ctx *gin.Context, claims authModel.AuthClaims) bool {
	origin := ctx.GetHeader("Origin")
	route := ctx.Request.Method + " " + ctx.FullPath()
	if claims.EventStepPending && !eventStepRoutes[route] {
		return false
	}
	switch eventSessionRoutes[route] {
	case eventSessionTenant:
		return p.onEventSite(origin, claims)
	case eventSessionPath:
		id, err := uuid.FromString(ctx.Param("id"))
		return err == nil && id == claims.EventID && (origin == "" || p.onEventSite(origin, claims))
	case eventSessionSite:
		if !p.onEventSite(origin, claims) {
			return false
		}
		query := ctx.Request.URL.Query()
		for _, kind := range query["site"] {
			if kind != siteModel.Event {
				return false
			}
		}
		for _, event := range query["event"] {
			if id, err := uuid.FromString(event); err != nil || id != claims.EventID {
				return false
			}
		}
		return true
	case eventSessionAny:
		return true
	default:
		return false
	}
}
