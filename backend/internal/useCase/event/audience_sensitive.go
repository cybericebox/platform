package event

import (
	"context"
	"fmt"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/model"
	eventFormModel "github.com/cybericebox/platform/backend/internal/model/eventForm"
	participantModel "github.com/cybericebox/platform/backend/internal/model/participant"
)

// checkAudienceNotSensitive refuses a rule that picks people by an answer to a sensitive question of the registration form:
// the list of who got the form would tell the answer to staff who may not read it.
func (u *EventUseCase) checkAudienceNotSensitive(ctx context.Context, eventID uuid.UUID, audience eventFormModel.Audience) error {
	if audience.Kind != eventFormModel.AudienceByAnswer || audience.Answer == nil {
		return nil
	}
	keys, err := u.forms.RegistrationSensitiveKeys(ctx, eventID)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to read the sensitive questions of the registration form").Err()
	}
	if keys[audience.Answer.Key] {
		return participantModel.ErrParticipantFormInvalid.WithMessage(fmt.Sprintf("people cannot be picked by the answer to the sensitive question %q", audience.Answer.Key)).Err()
	}
	return nil
}

// checkSensitiveNotPicked refuses to mark a question of the registration form sensitive while a rule picks people by it.
func (u *EventUseCase) checkSensitiveNotPicked(ctx context.Context, eventID uuid.UUID, sensitive map[string]bool) error {
	if len(sensitive) == 0 {
		return nil
	}
	rules, err := u.forms.ByAnswerAudiences(ctx, eventID)
	if err != nil {
		return model.ErrPlatform.WithError(err).WithMessage("Failed to read the rules that pick people by an answer").Err()
	}
	for _, rule := range rules {
		if sensitive[rule.Key] {
			return participantModel.ErrParticipantFormInvalid.WithMessage(fmt.Sprintf("the question %q cannot be sensitive: the rule of the form %q picks people by its answer", rule.Key, rule.FormTitle)).Err()
		}
	}
	return nil
}
