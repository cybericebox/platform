package event

import (
	"context"
	"time"

	"github.com/gofrs/uuid"

	repositoryTools "github.com/cybericebox/platform/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/platform/backend/internal/model"
	eventConfigModel "github.com/cybericebox/platform/backend/internal/model/eventConfig"
	eventContentModel "github.com/cybericebox/platform/backend/internal/model/eventContent"
)

// A public event always has a main page: it is what a visitor meets. A closed one has none to show anybody.

// hasMainPage says that the published landing has something on it.
func (u *EventUseCase) hasMainPage(ctx context.Context, eventID uuid.UUID) (bool, error) {
	settings, err := u.content.GetSettings(ctx, eventID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return false, nil
		}
		return false, model.ErrPlatform.WithError(err).WithMessage("Failed to get event landing").Err()
	}
	return len(settings.Landing.Blocks) > 0, nil
}

// published says that the participants' access to the event has started.
func (u *EventUseCase) published(ctx context.Context, eventID uuid.UUID) (bool, error) {
	e, err := u.events.GetByID(ctx, eventID)
	if err != nil {
		return false, model.ErrPlatform.WithError(err).WithMessage("Failed to get event").Err()
	}
	return e.Lifecycle.Published(time.Now()), nil
}

// keepMainPage refuses to take the main page from a public event participants already have access to.
func (u *EventUseCase) keepMainPage(ctx context.Context, eventID uuid.UUID) error {
	config, err := u.configs.Get(ctx, eventID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return nil
		}
		return model.ErrPlatform.WithError(err).WithMessage("Failed to get event config").Err()
	}
	if config.Registration == eventConfigModel.RegistrationClose {
		return nil
	}
	open, err := u.published(ctx, eventID)
	if err != nil || !open {
		return err
	}
	return eventContentModel.ErrLandingRequired.Err()
}
