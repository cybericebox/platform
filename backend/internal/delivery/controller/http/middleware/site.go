package middleware

import (
	"context"
	"errors"
	"fmt"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"
	"golang.org/x/sync/singleflight"

	"github.com/cybericebox/platform/backend/internal/config"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventManagerModel "github.com/cybericebox/platform/backend/internal/model/eventManager"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	siteModel "github.com/cybericebox/platform/backend/internal/model/site"
)

// Tags of an event site are resolved to the event id through a lookup that is cached for a short while,
// so the per-tab pulse does not cost a query each time.
const (
	siteTagTTL      = 30 * time.Second
	siteTagMissTTL  = 10 * time.Second
	siteTagMaxItems = 10_000
)

// SiteResolver names the site a request comes from: the explicit site (and event) query parameters
// first, the Origin header when there is no site parameter. The Referer is never used.
type SiteResolver struct {
	hosts  config.HostsConfig
	lookup func(ctx context.Context, tag string) (SiteEvent, error)
	view   func(ctx context.Context, eventID, userID uuid.UUID, open bool) error
	now    func() time.Time
	flight singleflight.Group

	mu      sync.Mutex
	entries map[string]siteTagEntry
}

// SiteEvent is what the site of a request needs to know about the event of a tag (see EventTenant).
type SiteEvent struct {
	ID           uuid.UUID
	Public, Open bool
}

type siteTagEntry struct {
	event   SiteEvent
	found   bool
	expires time.Time
}

// NewSiteResolver builds the resolver. lookup returns the event with the tag, or eventModel.ErrEventNotFound; view
// lets a signed-in person into one that lets no visitor in (EventResolver.RequireViewEvent).
func NewSiteResolver(hosts config.HostsConfig, lookup func(ctx context.Context, tag string) (SiteEvent, error),
	view func(ctx context.Context, eventID, userID uuid.UUID, open bool) error) *SiteResolver {
	return &SiteResolver{hosts: hosts, lookup: lookup, view: view, now: time.Now, entries: map[string]siteTagEntry{}}
}

type siteCtxKey struct{}

// SiteFromContext returns the site that ResolveSite stored.
func SiteFromContext(ctx context.Context) (siteModel.Site, bool) {
	site, ok := ctx.Value(siteCtxKey{}).(siteModel.Site)
	return site, ok
}

// ContextWithSite stores the site in ctx.
func ContextWithSite(ctx context.Context, site siteModel.Site) context.Context {
	return context.WithValue(ctx, siteCtxKey{}, site)
}

var (
	errSiteUnknown = errors.New("unknown site: pass the site query parameter or call from a platform site")
	errSiteEvent   = errors.New("invalid site and event context")
)

// Resolve is the pure part: query is the request query, origin the Origin header. An event site
// without a known event is eventModel.ErrEventNotFound; any other failure is a bad request.
func (r *SiteResolver) Resolve(ctx context.Context, query url.Values, origin string) (siteModel.Site, error) {
	kinds, hasSite := query["site"]
	events, hasEvent := query["event"]
	if hasSite && (len(kinds) != 1 || !siteModel.ValidKind(kinds[0])) {
		return siteModel.Site{}, errSiteEvent
	}
	if hasEvent && (len(events) != 1 || events[0] == "") {
		return siteModel.Site{}, errSiteEvent
	}
	if hasSite || hasEvent {
		kind := siteModel.Event
		if hasSite {
			kind = kinds[0]
		}
		return siteFromParams(kind, events, hasEvent)
	}
	return r.fromOrigin(ctx, origin)
}

// siteFromParams is the site named by the site and event parameters: only an event site has an event.
func siteFromParams(kind string, events []string, hasEvent bool) (siteModel.Site, error) {
	if kind != siteModel.Event {
		if hasEvent {
			return siteModel.Site{}, errSiteEvent
		}
		return siteModel.Site{Kind: kind}, nil
	}
	if !hasEvent {
		return siteModel.Site{}, errSiteEvent
	}
	id, err := uuid.FromString(events[0])
	if err != nil || id == uuid.Nil {
		return siteModel.Site{}, errSiteEvent
	}
	return siteModel.Site{Kind: kind, EventID: &id}, nil
}

func (r *SiteResolver) fromOrigin(ctx context.Context, origin string) (siteModel.Site, error) {
	if origin == "" {
		return siteModel.Site{}, errSiteUnknown
	}
	parsed, err := url.Parse(origin)
	if err != nil || parsed.Host == "" {
		return siteModel.Site{}, errSiteUnknown
	}
	host := strings.ToLower(strings.TrimSuffix(parsed.Hostname(), "."))
	switch host {
	case r.hosts.Root:
		return siteModel.Site{Kind: siteModel.Main}, nil
	case r.hosts.ID:
		return siteModel.Site{Kind: siteModel.ID}, nil
	case r.hosts.Admin:
		return siteModel.Site{Kind: siteModel.Admin}, nil
	case r.hosts.Exercises:
		return siteModel.Site{Kind: siteModel.Exercises}, nil
	}
	tag, ok := r.hosts.EventTag(host)
	if !ok {
		return siteModel.Site{}, errSiteUnknown
	}
	event, err := r.visibleEvent(ctx, tag)
	if err != nil {
		return siteModel.Site{}, err
	}
	return siteModel.Site{Kind: siteModel.Event, EventID: &event}, nil
}

// visibleEvent is the event of the tag as far as the caller may know of it: an event that lets no visitor in is as
// unknown as a missing one, unless the signed-in caller is of it.
func (r *SiteResolver) visibleEvent(ctx context.Context, tag string) (uuid.UUID, error) {
	event, lookupErr := r.event(ctx, tag)
	missing := errors.Is(lookupErr, eventModel.ErrEventNotFound.Err())
	if lookupErr != nil && !missing {
		return uuid.Nil, lookupErr
	}
	if !missing && event.Public {
		return event.ID, nil
	}
	claims, signedIn := rbac.CurrentUserSessionFromContext(ctx)
	if !signedIn {
		return uuid.Nil, eventModel.ErrEventNotFound.Err()
	}
	// Asked for a missing event too, so a refusal costs the same.
	err := r.view(ctx, event.ID, claims.UserID, event.Open)
	switch {
	case err != nil && !errors.Is(err, eventManagerModel.ErrEventManagementForbidden.Err()):
		return uuid.Nil, err
	case err != nil || missing:
		return uuid.Nil, eventModel.ErrEventNotFound.Err()
	}
	return event.ID, nil
}

func (r *SiteResolver) event(ctx context.Context, tag string) (SiteEvent, error) {
	now := r.now()
	r.mu.Lock()
	e, cached := r.entries[tag]
	r.mu.Unlock()
	if cached && now.Before(e.expires) {
		if !e.found {
			return SiteEvent{}, eventModel.ErrEventNotFound.Err()
		}
		return e.event, nil
	}
	v, err, _ := r.flight.Do(tag, func() (any, error) {
		return r.lookup(context.WithoutCancel(ctx), tag)
	})
	if err != nil {
		if !errors.Is(err, eventModel.ErrEventNotFound.Err()) {
			return SiteEvent{}, err
		}
		r.store(tag, siteTagEntry{expires: now.Add(siteTagMissTTL)})
		return SiteEvent{}, err
	}
	event, _ := v.(SiteEvent)
	r.store(tag, siteTagEntry{event: event, found: true, expires: now.Add(siteTagTTL)})
	return event, nil
}

func (r *SiteResolver) store(tag string, e siteTagEntry) {
	r.mu.Lock()
	if len(r.entries) >= siteTagMaxItems {
		r.entries = map[string]siteTagEntry{}
	}
	r.entries[tag] = e
	r.mu.Unlock()
}

// ResolveSite is the middleware: it stores the site in the request context. A request that names no
// site and has no platform Origin is a 400; an event site of no event is a 404 like every missing event.
func (r *SiteResolver) ResolveSite() gin.HandlerFunc {
	return func(ctx *gin.Context) {
		site, err := r.Resolve(ctx.Request.Context(), ctx.Request.URL.Query(), ctx.GetHeader("Origin"))
		if err != nil {
			switch {
			case errors.Is(err, eventModel.ErrEventNotFound.Err()):
				response.AbortWithNotFound(ctx)
			case errors.Is(err, errSiteUnknown), errors.Is(err, errSiteEvent):
				response.AbortWithBadRequest(ctx, fmt.Errorf("%w", err))
			default:
				response.AbortWithError(ctx, err)
			}
			return
		}
		ctx.Request = ctx.Request.WithContext(ContextWithSite(ctx.Request.Context(), site))
		ctx.Next()
	}
}
