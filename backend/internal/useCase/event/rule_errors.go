package event

import (
	"errors"

	eventFormModel "github.com/cybericebox/platform/backend/internal/model/eventForm"
	participantModel "github.com/cybericebox/platform/backend/internal/model/participant"
)

// ruleRefused turns a refusal of a delivery rule into the error the client gets: a 4xx that names the field and the reason.
func ruleRefused(err error) error {
	var rule *eventFormModel.RuleError
	if errors.As(err, &rule) {
		return participantModel.ErrEventFormRuleInvalid.WithMessage(rule.Message).
			WithPublicContext(participantModel.DetailField, rule.Field).WithPublicContext(participantModel.ContextRuleReason, rule.Code).Err()
	}
	return participantModel.ErrEventFormRuleInvalid.WithMessage(err.Error()).Err()
}
