package event

import (
	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/controller/http/response"
	participantModel "github.com/cybericebox/platform/backend/internal/model/participant"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	eventUseCase "github.com/cybericebox/platform/backend/internal/useCase/event"
)

type updateParticipantAnswersRequest struct {
	// Answers are the changed questions with their new values; an empty value clears one.
	Answers map[string]any `json:"Answers" binding:"required"`
	// Previous is what the organizer saw for those questions.
	Previous map[string]any `json:"Previous"`
}

type participantAnswersResponse struct {
	Answers map[string]any `json:"Answers"`
}

// @Summary Change a participant's ordinary answers as an organizer who manages participants
// @Tags events
// @Accept json
// @Produce json
// @Param id path string true "event ID"
// @Param userID path string true "participant user ID"
// @Param body body updateParticipantAnswersRequest true "changes and what was seen"
// @Success 200 {object} response.Response{data=participantAnswersResponse}
// @Router /events/{id}/manage/participants/{userID}/answers [put]
func (h *Handler) updateParticipantAnswers(ctx *gin.Context) {
	claims, ok := rbac.CurrentUserSessionFromContext(ctx.Request.Context())
	if !ok {
		response.AbortWithUnauthenticated(ctx)
		return
	}
	eventID, ok := parseEventID(ctx)
	if !ok {
		return
	}
	userID, ok := parseUserID(ctx)
	if !ok {
		return
	}
	var req updateParticipantAnswersRequest
	if err := ctx.ShouldBindJSON(&req); err != nil {
		response.AbortWithBadRequest(ctx, err)
		return
	}
	unseen, ok := h.unseenKeys(ctx, eventID, false)
	if !ok {
		return
	}
	answers, err := h.useCase.UpdateParticipantAnswers(ctx, eventID, userID, claims.UserID, eventUseCase.ParticipantAnswersEdit{Answers: req.Answers, Previous: req.Previous, Unseen: unseen})
	if err != nil {
		response.AbortWithError(ctx, err)
		return
	}
	for key := range unseen {
		delete(answers, key)
	}
	response.AbortWithData(ctx, participantAnswersResponse{Answers: answers})
}

// allowSeenValues refuses a change of an answer the caller does not see. false: the error is sent.
func (h *Handler) allowSeenValues(ctx *gin.Context, eventID uuid.UUID, teams bool, values map[string]any) bool {
	unseen, ok := h.unseenKeys(ctx, eventID, teams)
	if !ok {
		return false
	}
	for key := range values {
		if unseen[key] {
			response.AbortWithError(ctx, participantModel.ErrParticipantFieldNotEditable.Err())
			return false
		}
	}
	return true
}

// unseenKeys are the sensitive questions of the registration form (teams: of the team fields) for a caller without the
// personal-data key: what is not seen is not changed. false: the error is sent and the handler stops.
func (h *Handler) unseenKeys(ctx *gin.Context, eventID uuid.UUID, teams bool) (map[string]bool, bool) {
	private, ok := h.seesPersonalData(ctx, eventID)
	if !ok || private {
		return nil, ok
	}
	read := h.useCase.SensitiveRegistrationKeys
	if teams {
		read = h.useCase.SensitiveTeamKeys
	}
	keys, err := read(ctx, eventID)
	if err != nil {
		response.AbortWithError(ctx, err)
		return nil, false
	}
	return keys, true
}
