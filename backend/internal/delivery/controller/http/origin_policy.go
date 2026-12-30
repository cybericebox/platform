package http

import (
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/middleware"
)

// newOriginPolicy is the allow-list of browser origins for CORS and the origin guard.
func newOriginPolicy(deps Dependencies) middleware.OriginPolicy {
	return middleware.OriginPolicy{Hosts: deps.AuthConfig.Hosts}
}
