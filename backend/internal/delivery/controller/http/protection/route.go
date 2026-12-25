package protection

import (
	"github.com/gin-gonic/gin"

	"github.com/cybericebox/platform/backend/internal/authz"
)

// declContextKey holds the authz declaration of the route on the gin context.
const declContextKey = "authz.decl"

// Route declares a route: its scope source and relation, which the admission by rights reads (the rights themselves
// are in routerights). gate is the sign-in gate of the route; nil is a route behind the gate of its group, or a public
// flow without one. The admission happens here or in the gate, after the caller is known and before the next layer.
func (p *Protection) Route(decl authz.Decl, gate gin.HandlerFunc) gin.HandlerFunc {
	return func(ctx *gin.Context) {
		ctx.Set(declContextKey, decl)
		if gate != nil {
			gate(ctx)
			return
		}
		p.admit(ctx, decl)
	}
}

// DeclFromContext returns the declaration Route recorded for the request.
func DeclFromContext(ctx *gin.Context) (authz.Decl, bool) {
	v, ok := ctx.Get(declContextKey)
	if !ok {
		return authz.Decl{}, false
	}
	d, ok := v.(authz.Decl)
	return d, ok
}
