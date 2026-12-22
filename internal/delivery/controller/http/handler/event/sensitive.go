package event

import (
	"errors"

	"github.com/gin-gonic/gin"
	"github.com/gofrs/uuid"

	"github.com/cybericebox/backend/internal/delivery/controller/http/response"
	eventContentModel "github.com/cybericebox/backend/internal/model/eventContent"
	eventUseCase "github.com/cybericebox/backend/internal/useCase/event"
)

var errSensitiveFilter = errors.New("a sensitive answer cannot be searched without the personal-data key")

// redactSensitive removes the answers to sensitive questions from the rows a caller sees when the caller does not hold the
// personal-data key (private false). false: the error is sent and the handler stops.
func (h *Handler) redactSensitive(ctx *gin.Context, eventID uuid.UUID, private bool, participants []participantResponse, teams []teamResponse) bool {
	if private {
		return true
	}
	if len(participants) > 0 {
		keys, err := h.useCase.SensitiveRegistrationKeys(ctx, eventID)
		if err != nil {
			response.AbortWithError(ctx, err)
			return false
		}
		for i := range participants {
			participants[i].Answers = eventContentModel.WithoutSensitiveAnswers(participants[i].Answers, keys)
		}
	}
	if len(teams) > 0 {
		keys, err := h.useCase.SensitiveTeamKeys(ctx, eventID)
		if err != nil {
			response.AbortWithError(ctx, err)
			return false
		}
		for i := range teams {
			teams[i].ExtraFields = eventContentModel.WithoutSensitiveAnswers(teams[i].ExtraFields, keys)
		}
	}
	return true
}

// allowAnswerFilters says whether the filters may run. It stops a search over a sensitive answer by a caller without the
// personal-data key (a count or a row that matches would tell the answer). teams says the filters are over the team fields, otherwise the registration form.
func (h *Handler) allowAnswerFilters(ctx *gin.Context, eventID uuid.UUID, private, teams bool, filters []eventUseCase.AnswerFilter) bool {
	if private || len(filters) == 0 {
		return true
	}
	var keys map[string]bool
	var err error
	if teams {
		keys, err = h.useCase.SensitiveTeamKeys(ctx, eventID)
	} else {
		keys, err = h.useCase.SensitiveRegistrationKeys(ctx, eventID)
	}
	if err != nil {
		response.AbortWithError(ctx, err)
		return false
	}
	for _, filter := range filters {
		if keys[filter.Key] {
			response.AbortWithBadRequest(ctx, errSensitiveFilter)
			return false
		}
	}
	return true
}
