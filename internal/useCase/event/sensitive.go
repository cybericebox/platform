package event

import (
	"context"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/backend/internal/model"
	eventContentModel "github.com/cybericebox/backend/internal/model/eventContent"
)

// sensitiveDays is the number the form shows next to a sensitive question: how long after the event the answer is kept.
func sensitiveDays(document eventContentModel.Document) int {
	if document.HasSensitive() {
		return eventContentModel.SensitiveRetentionDays
	}
	return 0
}

// SensitiveRegistrationKeys is the keys of the sensitive questions of the registration form: the answers to them are shown
// only to staff who hold the personal-data key.
func (u *EventUseCase) SensitiveRegistrationKeys(ctx context.Context, eventID uuid.UUID) (map[string]bool, error) {
	keys, err := u.forms.RegistrationSensitiveKeys(ctx, eventID)
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to read the sensitive questions of the registration form").Err()
	}
	return keys, nil
}

// SensitiveTeamKeys is the same for the team fields.
func (u *EventUseCase) SensitiveTeamKeys(ctx context.Context, eventID uuid.UUID) (map[string]bool, error) {
	keys, err := u.forms.TeamSensitiveKeys(ctx, eventID)
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to read the sensitive questions of the team fields").Err()
	}
	return keys, nil
}
