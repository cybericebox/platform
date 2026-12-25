package protection

import (
	"context"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"
	"github.com/rs/zerolog/log"

	"github.com/cybericebox/platform/backend/internal/authz"
	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/audit"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/errjournal"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/routerights"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	secondFactorModel "github.com/cybericebox/platform/backend/internal/model/secondFactor"
)

// RightsStore reads the grants of a person and what the objects of a path belong to.
type RightsStore interface {
	rights.Store
	routerights.Objects
}

// withChecker puts the checker of this request on its context, for the route and the checks behind it.
func (p *Protection) withChecker(ctx *gin.Context) {
	if p.rights == nil {
		return
	}
	if _, ok := rights.From(ctx.Request.Context()); ok {
		return
	}
	checker := rights.NewChecker(rights.Memo(p.rights), p.factors, nil)
	ctx.Request = ctx.Request.WithContext(rights.WithChecker(ctx.Request.Context(), checker))
}

// admit lets the request into a route that has a line in the table of rights only when the rights of the caller open
// it; a route without a line asks no right (a session, the caller's own data, a public flow). A route that also admits
// through a relation (author, owner of the object) passes to its use case, which checks the relation. It reports false
// when the request was refused and answered.
func (p *Protection) admit(ctx *gin.Context, decl authz.Decl) bool {
	need, listed := routerights.Of(ctx.Request.Method, ctx.FullPath())
	if !listed {
		return true
	}
	p.withChecker(ctx)
	checker, ok := rights.From(ctx.Request.Context())
	claims, signedIn := rbac.CurrentUserSessionFromContext(ctx.Request.Context())
	if !ok || !signedIn {
		response.AbortWithForbidden(ctx)
		return false
	}
	verdict, by, _, err := routerights.Admit(ctx.Request.Context(), checker, p.rights, routerights.Request{
		UserID: claims.UserID, Method: ctx.Request.Method, Path: ctx.FullPath(), Decl: decl, Param: ctx.Param,
		Tenant: uuid.Nil,
	})
	switch {
	case err != nil:
		// The check could not run: fail closed.
		log.Warn().Err(err).Str("route", ctx.FullPath()).Msg("Failed to check the rights of a route")
		response.AbortWithError(ctx, err)
		return false
	case verdict == routerights.Admitted:
		audit.SetRight(ctx, string(by))
		return p.confirmed(ctx)
	case decl.Relation != "":
		return p.confirmed(ctx)
	}
	// The journal records which right refused: refusals point at wrong rights.
	// Asking for the second factor is a step of the flow, not a refusal to keep.
	if verdict == routerights.SecondFactorNeeded {
		response.AbortWithError(ctx, secondFactorModel.ErrSecondFactorNeeded.Err())
		return false
	}
	for _, r := range need.Rights() {
		errjournal.SetPermission(ctx, string(r))
		break
	}
	response.AbortWithForbidden(ctx)
	return false
}

// confirmed asks the fresh confirmation (step-up) the table of confirmations names for the route: at once, or by
// handing it to the use case, which knows what is changed. With AUTHZ_STEP_UP_REQUIRED off nothing is asked.
func (p *Protection) confirmed(ctx *gin.Context) bool {
	switch routerights.ConfirmationOf(ctx.Request.Method, ctx.FullPath()) {
	case routerights.ConfirmAlways:
		return p.stepUp(ctx, secondFactorModel.StepUpWindow, false)
	case routerights.ConfirmByCase:
		ctx.Request = ctx.Request.WithContext(secondFactorModel.WithConfirmation(ctx.Request.Context(), func(c context.Context) error {
			return p.checkStepUp(c, secondFactorModel.StepUpWindow, false)
		}))
	}
	return true
}
