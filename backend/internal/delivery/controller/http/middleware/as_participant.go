package middleware

import (
	"context"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
)

// OrganisersTeam returns the context of a request made for the hidden team of the organisers, unchanged when the person
// may not play for it.
type OrganisersTeam func(ctx context.Context, eventID, userID uuid.UUID) (context.Context, error)

// AsParticipant answers a signed-in caller of a participant route as a member of the hidden team of the organisers when
// they may play for it: the right alone decides, the client asks for nothing. It runs after the protection of the route,
// which puts the checker of rights into the context. It reports false when the request has been answered with an error.
func AsParticipant(ctx *gin.Context, eventID uuid.UUID, team OrganisersTeam) bool {
	claims, ok := rbac.CurrentUserSessionFromContext(ctx.Request.Context())
	if !ok {
		return true
	}
	marked, err := team(ctx.Request.Context(), eventID, claims.UserID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return false
	}
	ctx.Request = ctx.Request.WithContext(marked)
	return true
}
