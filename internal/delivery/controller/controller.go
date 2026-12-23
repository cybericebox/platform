package controller

import (
	"context"

	"github.com/cybericebox/backend/internal/authz"
	"github.com/cybericebox/backend/internal/authz/rights"
	"github.com/cybericebox/backend/internal/config"
	"github.com/cybericebox/backend/internal/delivery/controller/http"
	"github.com/cybericebox/backend/internal/delivery/controller/http/errjournal"
	"github.com/cybericebox/backend/internal/delivery/controller/http/protection"
)

type (
	Controller struct {
		httpController *http.Controller
	}

	IUseCase interface {
		http.IUseCase
	}

	Dependencies struct {
		UseCase              IUseCase
		HTTPControllerConfig config.HTTPControllerConfig
		AuthConfig           config.AuthConfig
		RateLimit            config.RateLimitConfig
		Inflight             config.InflightConfig
		// ErrorJournal captures HTTP errors; nil captures nothing.
		ErrorJournal errjournal.Sink
		// Rights reads the grants the routes ask for; Factors says who has a second factor.
		Rights  protection.RightsStore
		Factors rights.Factors
		// Authorizer lists the keys of GET /auth/access.
		Authorizer authz.Authorizer
	}
)

func NewController(deps Dependencies) *Controller {
	return &Controller{
		httpController: http.NewController(
			http.Dependencies{
				Config:       &deps.HTTPControllerConfig,
				UseCase:      deps.UseCase,
				AuthConfig:   deps.AuthConfig,
				RateLimit:    deps.RateLimit,
				Inflight:     deps.Inflight,
				ErrorJournal: deps.ErrorJournal,
				Rights:       deps.Rights,
				Factors:      deps.Factors,
				Authorizer:   deps.Authorizer,
			},
		),
	}
}

func (c *Controller) Start() {
	c.httpController.Start()
}

func (c *Controller) Stop(ctx context.Context) {
	c.httpController.Stop(ctx)
}
