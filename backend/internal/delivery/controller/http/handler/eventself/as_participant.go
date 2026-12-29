package eventself

import (
	"context"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/middleware"
)

// organisersTeamEntry is the optional use case port behind the «as a participant» view of the organisers.
type organisersTeamEntry interface {
	AsOrganisersTeam(ctx context.Context, eventID, userID uuid.UUID) (context.Context, error)
}

// asParticipant lets an organiser with the preview right act for the hidden team of the organisers. Only the routes it
// is put on answer that way: registration and team membership do not.
func (h *Handler) asParticipant(ctx *gin.Context) {
	entry, ok := h.useCase.(organisersTeamEntry)
	if !ok {
		return
	}
	var eventID uuid.UUID
	if tenant, found := middleware.EventTenantFromContext(ctx.Request.Context()); found {
		eventID = tenant.EventID
	} else if id, err := uuid.FromString(ctx.Param("id")); err == nil {
		eventID = id
	} else {
		return
	}
	middleware.AsParticipant(ctx, eventID, entry.AsOrganisersTeam)
}
