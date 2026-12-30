package event

import (
	"context"
	"slices"

	"github.com/gofrs/uuid"

	repositoryTools "github.com/cybericebox/platform/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/platform/backend/internal/model"
	eventContentModel "github.com/cybericebox/platform/backend/internal/model/eventContent"
	participantModel "github.com/cybericebox/platform/backend/internal/model/participant"
)

// Before a person confirms or fills what closes the tasks, the API gives them nothing of the tasks: the participant routes that
// carry task data ask RequireTasksOpen, and the participant info says only that they are closed and what waits.

// taskVariables are the page variables that tell something of the tasks.
var taskVariables = []string{"event.challengeCount", "event.availableChallengeCount", "event.solvedChallengeCount", "event.solveCount"}

// tasksWaiting lists the pages and forms that close the tasks for the person; empty when they are open. The organisers
// playing for their hidden team and people without anything to confirm (staff, guests) are never held.
func (u *EventUseCase) tasksWaiting(ctx context.Context, eventID, userID uuid.UUID) ([]BlockingItem, error) {
	if _, organiser := participantModel.HiddenTeamOf(ctx, eventID, userID); organiser {
		return []BlockingItem{}, nil
	}
	if u.forms == nil || u.pageGates == nil {
		return []BlockingItem{}, nil
	}
	// Only someone who takes part is held: staff and visitors have nothing to confirm.
	p, err := u.participants.Get(ctx, eventID, userID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return []BlockingItem{}, nil
		}
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to get event participant").Err()
	}
	return u.waitingOf(ctx, p)
}

// waitingOf is tasksWaiting for a participant already read.
func (u *EventUseCase) waitingOf(ctx context.Context, p participantModel.Participant) ([]BlockingItem, error) {
	if u.forms == nil || u.pageGates == nil {
		return []BlockingItem{}, nil
	}
	team := uuid.Nil
	if p.TeamID != nil {
		team = *p.TeamID
	}
	_, items, err := loadGates(ctx, u.accessRepos(), p.EventID, p.UserID, team)
	if err != nil {
		return nil, err
	}
	waiting := []BlockingItem{}
	for _, item := range items {
		if slices.Contains(item.Blocks, string(eventContentModel.BlockTasks)) {
			waiting = append(waiting, item)
		}
	}
	return waiting, nil
}

// RequireTasksOpen refuses a person for whom a page or a form still closes the tasks.
func (u *EventUseCase) RequireTasksOpen(ctx context.Context, eventID, userID uuid.UUID) error {
	waiting, err := u.tasksWaiting(ctx, eventID, userID)
	if err != nil {
		return err
	}
	if len(waiting) > 0 {
		return participantModel.ErrEventTasksClosed.Err()
	}
	return nil
}

// TasksClosed says whether RequireTasksOpen would refuse the person.
func (u *EventUseCase) TasksClosed(ctx context.Context, eventID, userID uuid.UUID) (bool, error) {
	waiting, err := u.tasksWaiting(ctx, eventID, userID)
	return len(waiting) > 0, err
}
