package handler

import (
	"context"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/authz"
	"github.com/cybericebox/platform/backend/internal/config"
	accessGroupHandler "github.com/cybericebox/platform/backend/internal/delivery/controller/http/handler/accessGroup"
	accessRoleHandler "github.com/cybericebox/platform/backend/internal/delivery/controller/http/handler/accessRole"
	adminAuditHandler "github.com/cybericebox/platform/backend/internal/delivery/controller/http/handler/adminAudit"
	assistantHandler "github.com/cybericebox/platform/backend/internal/delivery/controller/http/handler/assistant"
	authHandler "github.com/cybericebox/platform/backend/internal/delivery/controller/http/handler/auth"
	brainHandler "github.com/cybericebox/platform/backend/internal/delivery/controller/http/handler/brain"
	clientAddressHandler "github.com/cybericebox/platform/backend/internal/delivery/controller/http/handler/clientAddress"
	dashboardHandler "github.com/cybericebox/platform/backend/internal/delivery/controller/http/handler/dashboard"
	errorJournalHandler "github.com/cybericebox/platform/backend/internal/delivery/controller/http/handler/errorJournal"
	eventHandler "github.com/cybericebox/platform/backend/internal/delivery/controller/http/handler/event"
	eventAnalyticsHandler "github.com/cybericebox/platform/backend/internal/delivery/controller/http/handler/eventAnalytics"
	eventStaffHandler "github.com/cybericebox/platform/backend/internal/delivery/controller/http/handler/eventStaff"
	eventselfHandler "github.com/cybericebox/platform/backend/internal/delivery/controller/http/handler/eventself"
	exerciseHandler "github.com/cybericebox/platform/backend/internal/delivery/controller/http/handler/exercise"
	fairplayHandler "github.com/cybericebox/platform/backend/internal/delivery/controller/http/handler/fairplay"
	imageRegistryHandler "github.com/cybericebox/platform/backend/internal/delivery/controller/http/handler/imageRegistry"
	infrastructureHandler "github.com/cybericebox/platform/backend/internal/delivery/controller/http/handler/infrastructure"
	mailHandler "github.com/cybericebox/platform/backend/internal/delivery/controller/http/handler/mail"
	messagingHandler "github.com/cybericebox/platform/backend/internal/delivery/controller/http/handler/messaging"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/handler/notification"
	platformAnalyticsHandler "github.com/cybericebox/platform/backend/internal/delivery/controller/http/handler/platformAnalytics"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/handler/platformSettings"
	resourceCalendarHandler "github.com/cybericebox/platform/backend/internal/delivery/controller/http/handler/resourceCalendar"
	resourceRequestsHandler "github.com/cybericebox/platform/backend/internal/delivery/controller/http/handler/resourceRequests"
	signalsHandler "github.com/cybericebox/platform/backend/internal/delivery/controller/http/handler/signals"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/handler/user"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/middleware"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	eventUseCase "github.com/cybericebox/platform/backend/internal/useCase/event"
)

type (
	Handler struct {
		useCase IUseCase
		prot    Protector
		cfg     config.AuthConfig
	}

	// IUseCase is the union of every sub-handler's useCase port. The aggregate
	// useCase satisfies it structurally.
	IUseCase interface {
		authHandler.IUseCase
		platformSettings.IUseCase
		notification.IUseCase
		messagingHandler.IUseCase
		user.IUseCase
		exerciseHandler.IUseCase
		eventHandler.IUseCase
		eventselfHandler.IUseCase
		eventselfHandler.SignInCodeUseCase
		eventselfHandler.EventRenderUseCase
		eventAnalyticsHandler.IUseCase
		platformAnalyticsHandler.IUseCase
		infrastructureHandler.IUseCase
		resourceCalendarHandler.IUseCase
		resourceRequestsHandler.IUseCase
		adminAuditHandler.IUseCase
		clientAddressHandler.IUseCase
		accessGroupHandler.IUseCase
		eventStaffHandler.IUseCase
		accessRoleHandler.IUseCase
		fairplayHandler.IUseCase
		dashboardHandler.IUseCase
		errorJournalHandler.IUseCase
		signalsHandler.IUseCase
		mailHandler.IUseCase
		imageRegistryHandler.IUseCase
		assistantHandler.IUseCase
		brainHandler.IUseCase
		assistantHandler.IStatsUseCase
		assistantHandler.IMeasureUseCase
		assistantHandler.IOpponentUseCase

		// ResolveEventByTag backs the participant-route tenant-resolution
		// middleware (see Init) — the aggregator builds
		// middleware.ResolveEventTenant from this and h.domain, rather than
		// threading the middleware in from controller.go.
		ResolveEventByTag(ctx context.Context, tag string, now time.Time) (eventUseCase.EventTenantView, error)
		RequireViewEvent(ctx context.Context, eventID, userID uuid.UUID, open bool) error
	}

	// Protector is the subset of the protection middleware the handler aggregator needs.
	Protector interface {
		Authenticate(ctx *gin.Context, value string)
		DeAuthenticate(ctx *gin.Context)
		AuthenticateEventSession(ctx *gin.Context, value string)
		RequireCaptcha(action string) gin.HandlerFunc
		RequirePermission(required rbac.Permission) gin.HandlerFunc
		// Route records a route's access declaration in front of its legacy gate (plan P1b).
		Route(decl authz.Decl, legacy gin.HandlerFunc) gin.HandlerFunc
		// RequireStepUp asks a recent confirmation for a grant, role, group or owner change (spec §6.6).
		RequireStepUp(maxAge time.Duration, requireFactor bool) gin.HandlerFunc
		// StreamSession is the check an open stream repeats on its session.
		StreamSession(ctx *gin.Context) func(context.Context) bool
		// Allows says whether the rights of a user open a read now; a stream asks it for each name it grants.
		Allows(ctx context.Context, userID uuid.UUID, path string, decl authz.Decl, param func(string) string) (bool, error)
	}
)

func NewAPIHandler(useCase IUseCase, prot Protector, cfg config.AuthConfig) *Handler {
	return &Handler{useCase: useCase, prot: prot, cfg: cfg}
}

func (h *Handler) Init(router *gin.Engine) {
	baseAPI := router.Group("api")
	{

		platformSettings.NewSettingAPIHandler(h.useCase, h.prot).Init(baseAPI)
		imageRegistryHandler.New(h.useCase, h.prot).Init(baseAPI)
		adminAuditHandler.New(h.useCase, h.prot).Init(baseAPI)
		clientAddressHandler.New(h.useCase, h.prot).Init(baseAPI)
		accessGroupHandler.New(h.useCase, h.prot).Init(baseAPI)
		eventStaffHandler.New(h.useCase, h.prot).Init(baseAPI)
		accessRoleHandler.New(h.useCase, h.prot).Init(baseAPI)
		fairplayHandler.New(h.useCase, h.prot).Init(baseAPI)
		dashboardHandler.New(h.useCase, h.prot).Init(baseAPI)
		errorJournalHandler.New(h.useCase, h.prot).Init(baseAPI)

		user.NewUserAPIHandler(h.useCase, h.prot).Init(baseAPI)

		// The site of a request (pulse, banners, inbox): the site query parameter, else the Origin.
		site := middleware.NewSiteResolver(h.cfg.Hosts, func(ctx context.Context, tag string) (middleware.SiteEvent, error) {
			tenant, err := h.useCase.ResolveEventByTag(ctx, tag, time.Now())
			return middleware.SiteEvent{ID: tenant.EventID, Public: tenant.Public, Open: tenant.Open}, err
		}, func(ctx context.Context, eventID, userID uuid.UUID, open bool) error {
			return h.useCase.RequireViewEvent(ctx, eventID, userID, open)
		}).ResolveSite()
		notification.NewNotificationsAPIHandler(h.useCase, h.prot, site).Init(baseAPI)
		signalsHandler.New(h.useCase, h.prot, site).Init(baseAPI)
		messagingHandler.NewMessagingAPIHandler(h.useCase, h.prot).Init(baseAPI)

		exerciseHandler.NewExerciseAPIHandler(h.useCase, h.prot).Init(baseAPI)
		assistantHandler.New(h.useCase, h.prot).Init(baseAPI)
		assistantHandler.NewStats(h.useCase, h.prot).Init(baseAPI)
		assistantHandler.NewMeasure(h.useCase, h.prot).Init(baseAPI)
		assistantHandler.NewOpponent(h.useCase, h.prot).Init(baseAPI)
		brainHandler.New(h.useCase, h.prot).Init(baseAPI)

		eventHandler.NewEventAPIHandler(h.useCase, h.prot).Init(baseAPI)
		eventAnalyticsHandler.NewEventAnalyticsAPIHandler(h.useCase, h.prot).Init(baseAPI)
		platformAnalyticsHandler.NewPlatformAnalyticsAPIHandler(h.useCase, h.prot).Init(baseAPI)

		mailHandler.NewMailAPIHandler(h.useCase, h.prot).Init(baseAPI)

		infrastructureHandler.NewInfrastructureAPIHandler(h.useCase, h.prot).Init(baseAPI)
		resourceCalendarHandler.NewResourceCalendarAPIHandler(h.useCase, h.prot).Init(baseAPI)
		resourceRequestsHandler.New(h.useCase, h.prot).Init(baseAPI)

		// Participant routes live on the event's own tenant subdomain, so
		// they need the Origin-resolved tenant on top of the PermSelf gate;
		// built here (not threaded from controller.go) since the aggregator
		// already holds both the use case and the apex domain.
		resolveTenant := middleware.ResolveEventTenant(middleware.NewEventTenantResolver(h.useCase), h.cfg.Hosts)
		resolveSite := middleware.ResolveEventSiteUngated(middleware.NewEventTenantResolver(h.useCase), h.cfg.Hosts)
		eventselfHandler.NewEventSelfAPIHandler(h.useCase, h.prot).WithSignInByCode(h.useCase, h.prot.AuthenticateEventSession, resolveSite).WithOpening(h.cfg.Hosts).Init(baseAPI, resolveTenant)
		eventselfHandler.NewEventRenderAPIHandler(h.useCase, h.prot, h.cfg).Init(baseAPI)

		authHandler.NewAuthAPIHandler(h.useCase, h.prot, h.cfg).Init(baseAPI, baseAPI)
	}
}
