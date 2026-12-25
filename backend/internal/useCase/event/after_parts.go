package event

import (
	"context"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventExerciseRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventStageRepo"
	"github.com/cybericebox/platform/backend/internal/model"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventExerciseModel "github.com/cybericebox/platform/backend/internal/model/eventExercise"
)

// afterWorld is the parts of the big tasks of an event as the order of the big tasks reads them, with changes not yet written.
type afterWorld struct {
	stageOf map[uuid.UUID]*uuid.UUID
	stages  map[uuid.UUID]eventModel.Stage
	edges   map[uuid.UUID][]uuid.UUID
}

func (u *EventUseCase) loadAfterWorld(ctx context.Context, repo IRepository, eventID uuid.UUID) (afterWorld, error) {
	sets := eventExerciseRepo.New(repo)
	all, err := sets.List(ctx, eventID)
	if err != nil {
		return afterWorld{}, model.ErrPlatform.WithError(err).WithMessage("Failed to list event exercises").Err()
	}
	edges, err := sets.After(ctx, eventID)
	if err != nil {
		return afterWorld{}, model.ErrPlatform.WithError(err).WithMessage("Failed to read the order of the big tasks").Err()
	}
	stages, err := eventStageRepo.New(repo).List(ctx, eventID)
	if err != nil {
		return afterWorld{}, model.ErrPlatform.WithError(err).WithMessage("Failed to list event stages").Err()
	}
	world := afterWorld{stageOf: make(map[uuid.UUID]*uuid.UUID, len(all)), stages: make(map[uuid.UUID]eventModel.Stage, len(stages)), edges: edges}
	for _, set := range all {
		world.stageOf[set.ID] = set.StageID
	}
	for _, stage := range stages {
		world.stages[stage.ID] = stage
	}
	return world, nil
}

func (w afterWorld) part(task uuid.UUID) eventExerciseModel.AfterPart {
	id := w.stageOf[task]
	if id == nil {
		return eventExerciseModel.AfterPart{}
	}
	stage := w.stages[*id]
	return eventExerciseModel.AfterPart{ID: id, Chosen: stage.ParticipantsMode == eventModel.ParticipantsChosen, OpensAt: stage.OpensAt}
}

// check refuses the first link of the order (only those the filter keeps) a team could never finish.
func (w afterWorld) check(keep func(task, after uuid.UUID) bool) error {
	for task, afters := range w.edges {
		for _, after := range afters {
			if keep != nil && !keep(task, after) {
				continue
			}
			if err := eventExerciseModel.CheckAfterPart(w.part(task), w.part(after)); err != nil {
				return err
			}
		}
	}
	return nil
}
