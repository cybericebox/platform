// Package middleware also implements Origin-based event-tenant resolution:
// event-participant routes live on a per-event subdomain (https://<tag>.<apex>)
// rather than a fixed host, so the tenant (which live event a request belongs
// to) cannot be read off the request path the way api.<domain> is. Instead it
// is resolved from the Origin header — the same header CORS (cors.go) already
// validates as a platform subdomain for credentialed cross-origin calls — by
// reading its subdomain label as the event tag and loading the live event for
// it. The resolved tenant travels through the request context as ONE bundle
// (EventTenant), mirroring rbac.Claims.
package middleware

import (
	"context"
	"errors"
	"net/url"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/config"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventManagerModel "github.com/cybericebox/platform/backend/internal/model/eventManager"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// EventTenant is the resolved tenant event for a request — the one bundle
// carried through the request context. There are deliberately no per-field
// producers/getters (mirrors rbac.Claims).
type EventTenant struct {
	EventID uuid.UUID
	Tag     string
	Public  bool
	// Open: the participants' access has started and not ended, whatever the type of the event.
	Open          bool
	AvailableFrom time.Time
	ArchiveAt     time.Time
}

type eventTenantCtxKey struct{}

// ContextWithEventTenant stores the resolved tenant event in ctx.
func ContextWithEventTenant(ctx context.Context, tenant EventTenant) context.Context {
	return context.WithValue(ctx, eventTenantCtxKey{}, tenant)
}

type privateEventGateKey struct{}

// PrivateEventGate admits a request to a non-public tenant event without a
// session: it is true only for proof bound to that very event (a working
// screen link of it).
type PrivateEventGate func(ctx context.Context, eventID uuid.UUID) bool

// ContextWithPrivateEventGate lets the routes that set it admit a non-public
// event when gate passes for it. A refusal is the same bare 404 as any other
// unresolved tenant, so nothing tells a valid token of another event apart.
func ContextWithPrivateEventGate(ctx context.Context, gate PrivateEventGate) context.Context {
	return context.WithValue(ctx, privateEventGateKey{}, gate)
}

// EventTenantFromContext returns the request's resolved tenant event and
// whether one is present (fail-closed — callers reject when absent).
func EventTenantFromContext(ctx context.Context) (EventTenant, bool) {
	tenant, ok := ctx.Value(eventTenantCtxKey{}).(EventTenant)
	return tenant, ok
}

// EventResolver resolves the live tenant event for a subdomain tag. Defined
// here (not reusing a useCase type) so this middleware package stays free of
// an internal/useCase import in its core handler logic; NewEventTenantResolver
// below adapts the event use case to this interface.
type EventResolver interface {
	ResolveEventByTag(ctx context.Context, tag string, now time.Time) (EventTenant, error)
	// RequireViewEvent lets a signed-in person into an event that lets no visitor in: its staff, and, while the
	// participants' access is open, the people of it. Everybody else gets ErrEventManagementForbidden.
	RequireViewEvent(ctx context.Context, eventID, userID uuid.UUID, open bool) error
}

// ResolveEventTenant returns a gin middleware that resolves the tenant event
// from the request's Origin header (its label under EVENT_DOMAIN is the
// event tag) and stores it in the request context as EventTenant.
//
// A closed event, one that is not open yet, an archived one and one that does not exist answer alike: the same bare
// 404, after the same work (for a visitor one read; for a signed-in stranger the same checks against no event).
func ResolveEventTenant(resolver EventResolver, hosts config.HostsConfig) gin.HandlerFunc {
	return func(ctx *gin.Context) {
		tenant, found, ok := tenantOfOrigin(ctx, resolver, hosts)
		if !ok {
			return
		}
		gate, gated := ctx.Request.Context().Value(privateEventGateKey{}).(PrivateEventGate)
		if !tenant.Public && !(gated && gate(ctx.Request.Context(), tenant.EventID)) {
			claims, signedIn := rbac.CurrentUserSessionFromContext(ctx.Request.Context())
			if !signedIn {
				response.AbortWithNotFound(ctx)
				return
			}
			err := resolver.RequireViewEvent(ctx.Request.Context(), tenant.EventID, claims.UserID, tenant.Open)
			if err != nil && !errors.Is(err, eventManagerModel.ErrEventManagementForbidden.Err()) {
				response.AbortWithError(ctx, err)
				return
			}
			if err != nil {
				response.AbortWithNotFound(ctx)
				return
			}
		}
		if !found {
			response.AbortWithNotFound(ctx)
			return
		}

		ctx.Request = ctx.Request.WithContext(ContextWithEventTenant(ctx.Request.Context(), tenant))
		ctx.Next()
	}
}

// ResolveEventSiteUngated resolves the site of the request without asking who may see it, for the one flow whose
// credential is its own (the entry code). The handler must answer a tag without an event (nil EventID) and a closed
// one the same way.
func ResolveEventSiteUngated(resolver EventResolver, hosts config.HostsConfig) gin.HandlerFunc {
	return func(ctx *gin.Context) {
		tenant, _, ok := tenantOfOrigin(ctx, resolver, hosts)
		if !ok {
			return
		}
		ctx.Request = ctx.Request.WithContext(ContextWithEventTenant(ctx.Request.Context(), tenant))
		ctx.Next()
	}
}

// tenantOfOrigin reads the event of the request's Origin. A tag without an event is a tenant with no EventID and
// found false; ok false means the request is answered already.
func tenantOfOrigin(ctx *gin.Context, resolver EventResolver, hosts config.HostsConfig) (tenant EventTenant, found, ok bool) {
	parsed, err := url.Parse(ctx.GetHeader("Origin"))
	if err != nil || parsed.Host == "" {
		response.AbortWithNotFound(ctx)
		return EventTenant{}, false, false
	}
	tag, isEventSite := hosts.EventTag(strings.ToLower(parsed.Hostname()))
	if !isEventSite {
		response.AbortWithNotFound(ctx)
		return EventTenant{}, false, false
	}
	tenant, err = resolver.ResolveEventByTag(ctx.Request.Context(), tag, time.Now())
	if errors.Is(err, eventModel.ErrEventNotFound.Err()) {
		return EventTenant{Tag: tag}, false, true
	}
	if err != nil {
		response.AbortWithError(ctx, err)
		return EventTenant{}, false, false
	}
	return tenant, true, true
}

// eventUseCase is the narrow port NewEventTenantResolver needs from the event
// application layer. *event.EventUseCase satisfies it structurally.
type eventUseCase interface {
	ResolveEventByTag(ctx context.Context, tag string, now time.Time) (event.EventTenantView, error)
	RequireViewEvent(ctx context.Context, eventID, userID uuid.UUID, open bool) error
}

// eventUseCaseResolver adapts eventUseCase to EventResolver. It is the "thin
// adapter over EventUseCase" that lets the event use case return its own
// view type (internal/useCase must not depend on this delivery package)
// while still satisfying EventResolver here.
type eventUseCaseResolver struct {
	uc eventUseCase
}

// NewEventTenantResolver builds the EventResolver ResolveEventTenant needs
// from the event use case. Construction lives here (not in the use case) so
// internal/useCase never imports a delivery package.
func NewEventTenantResolver(uc eventUseCase) EventResolver {
	return eventUseCaseResolver{uc: uc}
}

func (r eventUseCaseResolver) ResolveEventByTag(ctx context.Context, tag string, now time.Time) (EventTenant, error) {
	v, err := r.uc.ResolveEventByTag(ctx, tag, now)
	if err != nil {
		return EventTenant{}, err
	}
	return EventTenant{
		EventID:       v.EventID,
		Tag:           v.Tag,
		Public:        v.Public,
		Open:          v.Open,
		AvailableFrom: v.AvailableFrom,
		ArchiveAt:     v.ArchiveAt,
	}, nil
}

func (r eventUseCaseResolver) RequireViewEvent(ctx context.Context, eventID, userID uuid.UUID, open bool) error {
	return r.uc.RequireViewEvent(ctx, eventID, userID, open)
}
