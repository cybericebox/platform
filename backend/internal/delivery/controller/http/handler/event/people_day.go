package event

import (
	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/audit"
	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	adminAuditUseCase "github.com/cybericebox/platform/backend/internal/useCase/adminAudit"
	eventUseCase "github.com/cybericebox/platform/backend/internal/useCase/event"
)

type replaceMemberRequest struct {
	Email     string `json:"Email" binding:"required"`
	FirstName string `json:"FirstName"`
	LastName  string `json:"LastName"`
	// Fields are the answers of the registration form the organiser fills in for the new person.
	Fields map[string]any `json:"Fields"`
	// SendEmail false sends no mail (omitted: send): the organiser tells the person to come in.
	SendEmail *bool `json:"SendEmail"`
	// AcceptNow accepts the invitation for the new person at once.
	AcceptNow bool `json:"AcceptNow"`
}

type replaceMemberResponse struct {
	// UserID is the new person: the same whether their address had an account or not.
	UserID uuid.UUID `json:"UserID"`
	// Captain: the place was the captain's and is now the new person's.
	Captain bool `json:"Captain"`
	// Accepted: the invitation was accepted for the person.
	Accepted bool `json:"Accepted"`
}

// replaceMember godoc
// @Summary Replace a team member with another person, in one step
// @Description The old person leaves the team (in a formed team: the event) and loses at once the stand access, the VPN profile and the lab client of the event; their account is not touched. The new person is found or made by the address, gets an invitation to the same team (the captain's place stays the captain's) and the answer is the same whether the address had an account or not. A person who is already in the event is moved, not replaced in. Audited with ids only.
// @Tags events
// @Accept json
// @Produce json
// @Param id path string true "event ID"
// @Param teamID path string true "team ID"
// @Param userID path string true "the member who leaves"
// @Param body body replaceMemberRequest true "the new person"
// @Success 200 {object} response.Response{data=replaceMemberResponse}
// @Failure 409 {object} response.Response
// @Router /events/{id}/manage/teams/{teamID}/members/{userID}/replace [put]
func (h *Handler) replaceMember(ctx *gin.Context) {
	eventID, teamID, ok := parseManagedTeamID(ctx)
	if !ok {
		return
	}
	oldUserID, err := uuid.FromString(ctx.Param("userID"))
	if err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	claims, ok := rbac.CurrentUserSessionFromContext(ctx.Request.Context())
	if !ok {
		response.AbortWithUnauthenticated(ctx)
		return
	}
	var req replaceMemberRequest
	if bindErr := ctx.ShouldBindJSON(&req); bindErr != nil {
		response.AbortWithBadRequest(ctx, bindErr)
		return
	}
	audit.SetTarget(ctx, "team:"+teamID.String()+" participant:"+oldUserID.String())
	result, err := h.useCase.ReplaceTeamMember(ctx, eventID, teamID, oldUserID, claims.UserID, eventUseCase.ReplaceMemberInput{
		Email: req.Email, FirstName: req.FirstName, LastName: req.LastName, Fields: req.Fields,
		NoEmail: req.SendEmail != nil && !*req.SendEmail, AcceptNow: req.AcceptNow,
	})
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	// Ids only: the audit entry never holds the address or the name of the new person.
	audit.SetChanges(ctx, adminAuditUseCase.Diff(
		map[string]any{"Participant": oldUserID.String()},
		map[string]any{"Participant": result.UserID.String()},
		"Participant",
	))
	response.AbortWithData(ctx, replaceMemberResponse{UserID: result.UserID, Captain: result.Captain, Accepted: result.Accepted})
}
