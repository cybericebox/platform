package event

import (
	"context"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/flagFilterRepo"
	repositoryTools "github.com/cybericebox/platform/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/platform/backend/internal/model"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventStandModel "github.com/cybericebox/platform/backend/internal/model/eventStand"
	fairPlayCaseModel "github.com/cybericebox/platform/backend/internal/model/fairPlayCase"
)

// ReadinessView is the organizers' one look before the start: which tasks participants still do not see and which
// stands are not ready, with what each waits for.
type ReadinessView struct {
	// Ready: nothing to warn about.
	Ready bool
	// StartAt is the event start (nil: no schedule yet); Started: it has begun.
	StartAt *time.Time
	Started bool
	// UnpublishedTasks are the tasks of the active sets that are not published to participants.
	UnpublishedTasks []ReadinessTaskView
	// StandsApplicable: the event uses stands. Stands lists the teams whose stand is not ready (the moderators
	// team included) with the labs that are not ready; StandsTotal / StandsReady count every team stand.
	StandsApplicable bool
	StandsTotal      int
	StandsReady      int
	Stands           []StandTeamView
	// ShortFlags are the active sets with a task whose flag is drawn from fewer than 2^40 values: the rule of the foreign flag
	// (fair play) does not judge those, because equal short answers can be chance. It is a note, not a blocker: Ready ignores it.
	ShortFlags []ReadinessShortFlagView
}

// ReadinessShortFlagView is one set with a short flag template; Bits is the size of its smallest flag space (bit length).
type ReadinessShortFlagView struct {
	EventExerciseID uuid.UUID
	ExerciseID      uuid.UUID
	Name            string
	Bits            int
}

type ReadinessTaskView struct {
	ChallengeID uuid.UUID
	Name        string
	// ExerciseID is the set the task belongs to; StageID its stage, if any.
	ExerciseID uuid.UUID
	StageID    *uuid.UUID
}

// GetEventReadiness collects the unpublished tasks and the stands that are not ready for the event.
func (u *EventUseCase) GetEventReadiness(
	ctx context.Context,
	eventID uuid.UUID,
) (ReadinessView, error) {
	e, err := u.events.GetByID(ctx, eventID)
	if err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return ReadinessView{}, eventModel.ErrEventNotFound.Err()
		}
		return ReadinessView{}, model.ErrPlatform.WithError(err).
			WithMessage("Failed to get event").
			Err()
	}
	now := time.Now()
	view := ReadinessView{UnpublishedTasks: []ReadinessTaskView{}, Stands: []StandTeamView{}, ShortFlags: []ReadinessShortFlagView{}}
	if e.Lifecycle.Configured {
		start := e.Lifecycle.StartAt
		view.StartAt, view.Started = &start, e.Lifecycle.HasStarted(now)
	}
	tasks, err := u.eventChallenges.UnpublishedForEvent(ctx, eventID)
	if err != nil {
		return ReadinessView{}, model.ErrPlatform.WithError(err).
			WithMessage("Failed to list unpublished tasks").
			Err()
	}
	for _, task := range tasks {
		view.UnpublishedTasks = append(
			view.UnpublishedTasks,
			ReadinessTaskView{
				ChallengeID: task.ID,
				Name:        task.Name,
				ExerciseID:  task.EventExerciseID,
				StageID:     task.StageID,
			},
		)
	}
	if e.InfrastructureAllowed {
		stands, standsErr := u.GetEventStands(ctx, eventID)
		if standsErr != nil {
			return ReadinessView{}, standsErr
		}
		view.StandsApplicable, view.StandsTotal, view.StandsReady = true, stands.Summary.Total, stands.Summary.Ready
		for _, item := range stands.Items {
			if item.Status == eventStandModel.StatusReady {
				continue
			}
			view.Stands = append(view.Stands, item)
		}
	}
	view.ShortFlags = u.shortFlagSets(ctx, eventID)
	view.Ready = len(view.UnpublishedTasks) == 0 && len(view.Stands) == 0
	return view, nil
}

// shortFlagSets lists the active sets with a flag template too short for the rule of the foreign flag. Advisory: a failed read gives
// no list (the note is missing, nothing else breaks).
func (u *EventUseCase) shortFlagSets(ctx context.Context, eventID uuid.UUID) []ReadinessShortFlagView {
	out := []ReadinessShortFlagView{}
	rows, err := u.eventExercises.Details(ctx, eventID)
	if err != nil || len(rows) == 0 {
		return out
	}
	var versions []uuid.UUID
	for _, row := range rows {
		if row.EventExercise.DetachedAt == nil && row.EventExercise.SupersededAt == nil {
			versions = append(versions, row.EventExercise.ExerciseVersionID)
		}
	}
	flags, err := flagFilterRepo.New(u.repo).VersionTaskFlags(ctx, versions)
	if err != nil {
		return out
	}
	for _, row := range rows {
		if row.EventExercise.DetachedAt != nil || row.EventExercise.SupersededAt != nil {
			continue
		}
		smallest := 0
		for _, tasks := range flags[row.EventExercise.ExerciseVersionID] {
			for _, check := range tasks {
				if len(check.Values) == 0 {
					continue
				}
				set, setErr := check.Set()
				if setErr != nil {
					continue
				}
				if size := set.Size(); !fairPlayCaseModel.FlagSpaceEnough(size) && (smallest == 0 || size.BitLen() < smallest) {
					smallest = size.BitLen()
				}
			}
		}
		if smallest > 0 {
			out = append(out, ReadinessShortFlagView{EventExerciseID: row.EventExercise.ID, ExerciseID: row.EventExercise.ExerciseID, Name: row.ExerciseName, Bits: smallest})
		}
	}
	return out
}
