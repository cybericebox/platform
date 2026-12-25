package app

import (
	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/config"
)

// factorsOf is who has a second factor, as the checkers ask it: with the requirement off (development only, the
// config refuses it elsewhere) everybody does.
func factorsOf(cfg config.AuthConfig, real rights.Factors) rights.Factors {
	if !cfg.Authz.SecondFactorRequired {
		return rights.FactorsOff
	}
	return real
}
