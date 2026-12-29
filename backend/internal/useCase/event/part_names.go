package event

import (
	"context"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/model"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
)

// The name of a part that has not opened is the organizer's surprise: participants, guests and hall screens get its
// number and opening time, the name comes at that moment. The organizer may show the names beforehand.

// screenParts are the parts as a screen draws them for its reader. Staff get every part with its name. The others get
// no part that waits for its button and, unless the organizer chose otherwise, no name before the opening; next is the
// moment the closest of those names is due.
func (u *EventUseCase) screenParts(ctx context.Context, eventID uuid.UUID, staff bool, now time.Time) (parts []LiveScreenStageView, next *time.Time, err error) {
	stages, err := u.stages.List(ctx, eventID)
	if err != nil {
		return nil, nil, model.ErrPlatform.WithError(err).WithMessage("Failed to list event stages").Err()
	}
	// An event with one part without a name is an ordinary event: no screen draws a part.
	stages = eventModel.ParticipantParts(stages)
	if staff || len(stages) == 0 {
		return toLiveScreenStages(stages), nil, nil
	}
	shown, err := u.stages.NamesShown(ctx, eventID)
	if err != nil {
		return nil, nil, model.ErrPlatform.WithError(err).WithMessage("Failed to get the event setting of part names").Err()
	}
	parts = toLiveScreenStages(publicStages(stages))
	if shown {
		return parts, nil, nil
	}
	for i := range parts {
		if opens := parts[i].OpensAt; opens.After(now) {
			parts[i].Name = ""
			if next == nil || opens.Before(*next) {
				next = &opens
			}
		}
	}
	return parts, next, nil
}
