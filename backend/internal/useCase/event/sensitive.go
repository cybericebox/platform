package event

import (
	"context"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/model"
	eventContentModel "github.com/cybericebox/platform/backend/internal/model/eventContent"
	eventFormModel "github.com/cybericebox/platform/backend/internal/model/eventForm"
)

// sensitiveDays is the number the form shows next to a sensitive question: how long after the event the answer is kept.
func sensitiveDays(document eventContentModel.Document) int {
	if document.HasSensitive() {
		return eventContentModel.SensitiveRetentionDays
	}
	return 0
}

// sensitiveFromAcceptance reports whether the form's sensitive answers are counted from the acceptance: the event has
// neither a scheduled nor a planned finish (the same rule as the retention job).
func (u *EventUseCase) sensitiveFromAcceptance(ctx context.Context, eventID uuid.UUID, days int) (bool, error) {
	if days == 0 {
		return false, nil
	}
	e, err := u.events.GetByID(ctx, eventID)
	if err != nil {
		return false, model.ErrPlatform.WithError(err).WithMessage("Failed to get the event").Err()
	}
	return e.Lifecycle.FinishAt == nil && e.Lifecycle.PlannedFinishAt == nil, nil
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

// SensitiveFormKeys is the keys of the questions that were sensitive in any version of the form.
func (u *EventUseCase) SensitiveFormKeys(ctx context.Context, eventID, formID uuid.UUID) (map[string]bool, error) {
	if _, err := u.forms.GetForm(ctx, eventID, formID); err != nil {
		return nil, err
	}
	keys, err := u.forms.FormSensitiveKeys(ctx, formID)
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to read the sensitive questions of the form").Err()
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

// answerFileIsSensitive says the file was uploaded to a sensitive question of its form.
func (u *EventUseCase) answerFileIsSensitive(ctx context.Context, file eventFormModel.AnswerFile) (bool, error) {
	var (
		keys map[string]bool
		err  error
	)
	switch file.Scope {
	case eventFormModel.AnswerScopeParticipant:
		keys, err = u.forms.RegistrationSensitiveKeys(ctx, file.EventID)
	case eventFormModel.AnswerScopeTeam:
		keys, err = u.forms.TeamSensitiveKeys(ctx, file.EventID)
	case eventFormModel.AnswerScopeForm:
		if !file.FormID.Valid {
			return true, nil
		}
		keys, err = u.forms.FormSensitiveKeys(ctx, file.FormID.UUID)
	default:
		return true, nil
	}
	if err != nil {
		return false, model.ErrPlatform.WithError(err).WithMessage("Failed to read the sensitive questions").Err()
	}
	return keys[file.FieldKey], nil
}
