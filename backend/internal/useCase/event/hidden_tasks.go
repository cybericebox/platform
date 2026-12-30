package event

import (
	"context"
	"maps"
	"slices"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/teamChallengeRepo"
	"github.com/cybericebox/platform/backend/internal/model"
)

// hiddenTaskIDs is hiddenTasks as a list, for a count that leaves them out.
func (u *EventUseCase) hiddenTaskIDs(ctx context.Context, eventID uuid.UUID) ([]uuid.UUID, error) {
	hidden, err := u.hiddenTasks(ctx, eventID)
	if err != nil {
		return nil, err
	}
	return slices.Collect(maps.Keys(hidden)), nil
}

// hiddenTasks are the tasks whose module its setting hides now (not shown before its opening, or gone after its end).
// The board leaves them out by the rule of task access; every other list a participant or a screen reads takes their
// names and their number away by this one. A failed read fails the request: nothing hidden is shown by accident.
func (u *EventUseCase) hiddenTasks(ctx context.Context, eventID uuid.UUID) (map[uuid.UUID]bool, error) {
	modules, err := u.eventChallenges.HidingModules(ctx, eventID)
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to list the hidden modules").Err()
	}
	hidden := map[uuid.UUID]bool{}
	for _, m := range modules {
		place := teamChallengeRepo.Place{OpenMode: m.OpenMode, OpenAt: m.OpenAt, CloseAt: m.CloseAt, OpenedAt: m.OpenedAt, AfterDone: true,
			HiddenBeforeOpen: m.HiddenBeforeOpen, HiddenAfterClose: m.HiddenAfterClose}
		if !taskPlacement(place, m.At).HiddenBySetting(m.Stage) {
			continue
		}
		for _, id := range m.ChallengeIDs {
			hidden[id] = true
		}
	}
	return hidden, nil
}
