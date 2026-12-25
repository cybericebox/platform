package middleware

import (
	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
)

// SeesEventPersonalData tells whether the caller sees the participants' personal data of the event in full (email
// addresses, the SMTP username); without the right they are masked or hidden.
func SeesEventPersonalData(ctx *gin.Context, eventID uuid.UUID) (bool, error) {
	claims, ok := rbac.CurrentUserSessionFromContext(ctx.Request.Context())
	if !ok {
		return false, nil
	}
	return rights.Can(ctx.Request.Context(), claims.UserID, rights.EventParticipantsPersonal, rights.Event(eventID))
}
