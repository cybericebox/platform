package app

import (
	"github.com/cybericebox/platform/backend/internal/authz/guard"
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

// accessGuard builds the callers the use cases ask about, with the comparison when it is switched on.
func accessGuard(cfg config.AuthConfig, source guard.Source, real rights.Factors) *guard.Guard {
	g := guard.New(source, factorsOf(cfg, real))
	if cfg.Authz.Compare {
		g.CompareTo(guard.LogDisagreement)
	}
	return g
}
