package eventself

import (
	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/middleware"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
)

// tasksOpen stands on every participant route that carries task data: a person for whom a page or a form still closes
// the tasks gets the refusal and nothing else. It comes after asParticipant, which frees the organisers' hidden team.
// TestTasksStayClosedOnEveryParticipantRoute fails for a participant route nobody decided about.
func (h *Handler) tasksOpen(ctx *gin.Context) {
	claims, signedIn := rbac.CurrentUserSessionFromContext(ctx.Request.Context())
	if !signedIn {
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
	if err := h.useCase.RequireTasksOpen(ctx, eventID, claims.UserID); err != nil {
		response.AbortWithError(ctx, err)
	}
}
