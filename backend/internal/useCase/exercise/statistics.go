package exercise

import (
	"context"
	"slices"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/exerciseRepo"
	repositoryTools "github.com/cybericebox/platform/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/platform/backend/internal/model"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
)

// Figures are told from this many counted teams, and the events the person may not see are counted only when they
// hold this many together: fewer could be read by taking one's own events away from the total.
const statisticsMinTeams = 5

// ModuleStatistics is what the events made of a module. EventList holds only the events the person may see; the
// others are a number. SolvedAll is how many of SolvedAllOf teams solved every practical task, nil while too few.
type ModuleStatistics struct {
	Events                 int
	Teams                  int64
	LastUsedAt             *time.Time
	SolvedAll, SolvedAllOf *int64
	Tasks                  []ModuleTaskStatistics
	EventList              []ModuleStatisticsEvent
	OtherEvents            int
}

// ModuleTaskStatistics is one task; while Shown is false it carries no figures.
type ModuleTaskStatistics struct {
	Name               string
	Level              string
	Shown              bool
	Teams              int64
	Solved             int64
	Attempts           int64
	Hinted             int64
	MedianSolveSeconds *int64
}

type ModuleStatisticsEvent struct {
	ID      uuid.UUID
	Name    string
	StartAt time.Time
}

// GetModuleStatistics counts competing teams only: hidden teams and the demonstration are in no figure.
func (u *ExerciseUseCase) GetModuleStatistics(ctx context.Context, actor Actor, id uuid.UUID) (ModuleStatistics, error) {
	if _, err := u.exercises.GetByID(ctx, id); err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return ModuleStatistics{}, exerciseModel.ErrExerciseNotFound.Err()
		}
		return ModuleStatistics{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get exercise").Err()
	}
	seen, err := u.eventScopes(ctx, actor.UserID, rights.EventSee)
	if err != nil {
		return ModuleStatistics{}, err
	}
	results, err := u.eventScopes(ctx, actor.UserID, rights.EventStatsView)
	if err != nil {
		return ModuleStatistics{}, err
	}
	read, err := u.exercises.Statistics(ctx, id, exerciseRepo.StatisticsScope{AllEvents: results.All, Events: results.Events,
		MinTeams: statisticsMinTeams})
	if err != nil {
		return ModuleStatistics{}, model.ErrPlatform.WithError(err).WithMessage("Failed to read the module statistics").Err()
	}
	return shapeStatistics(read, seen, time.Now()), nil
}

// eventScopes are the events the person holds the right on; without a checker (a job) none.
func (u *ExerciseUseCase) eventScopes(ctx context.Context, userID uuid.UUID, right rights.Right) (rights.Scopes, error) {
	ctx, checker := u.checker(ctx)
	if checker == nil {
		return rights.Scopes{}, nil
	}
	scopes, err := checker.Scopes(ctx, userID, right)
	if err != nil {
		return rights.Scopes{}, model.ErrPlatform.WithError(err).WithMessage("Failed to read your rights").Err()
	}
	return scopes, nil
}

func seesEvent(scopes rights.Scopes, eventID uuid.UUID) bool {
	return scopes.All || slices.Contains(scopes.Events, eventID)
}

func shapeStatistics(read exerciseRepo.Statistics, seen rights.Scopes, now time.Time) ModuleStatistics {
	out := ModuleStatistics{Events: len(read.Events), Tasks: make([]ModuleTaskStatistics, 0, len(read.Tasks)),
		EventList: make([]ModuleStatisticsEvent, 0)}
	for _, event := range read.Events {
		// Events come newest first: the first one that has started is the last use.
		if out.LastUsedAt == nil && !event.StartAt.After(now) {
			at := event.StartAt
			out.LastUsedAt = &at
		}
		if !seesEvent(seen, event.ID) {
			out.OtherEvents++
			continue
		}
		out.EventList = append(out.EventList, ModuleStatisticsEvent{ID: event.ID, Name: event.Name, StartAt: event.StartAt})
	}
	if read.SolvedAllOf >= statisticsMinTeams {
		solved, of := read.SolvedAll, read.SolvedAllOf
		out.SolvedAll, out.SolvedAllOf = &solved, &of
	}
	for _, task := range read.Tasks {
		out.Teams = task.AllTeams
		row := ModuleTaskStatistics{Name: task.Name, Level: task.Level, Shown: task.Teams >= statisticsMinTeams}
		if row.Shown {
			row.Teams, row.Solved, row.Attempts, row.Hinted = task.Teams, task.Solved, task.Attempts, task.Hinted
			if task.MedianSolveSeconds >= 0 {
				median := task.MedianSolveSeconds
				row.MedianSolveSeconds = &median
			}
		}
		out.Tasks = append(out.Tasks, row)
	}
	return out
}
