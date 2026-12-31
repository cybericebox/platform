package exerciseRepo

import (
	"context"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
)

// StatisticsEvent is a configured event that has the module.
type StatisticsEvent struct {
	ID      uuid.UUID
	Name    string
	StartAt time.Time
}

// StatisticsTask is what the counted teams made of one task of the module. MedianSolveSeconds is -1 while nobody
// solved it; AllTeams is the plain number of teams over all tasks of all events.
type StatisticsTask struct {
	TaskID             uuid.UUID
	Name               string
	Level              string
	Teams              int64
	Solved             int64
	Attempts           int64
	Hinted             int64
	MedianSolveSeconds int64
	AllTeams           int64
}

// Statistics is the events that have the module (newest first), the figures of its tasks and how many of the counted
// teams solved all of them.
type Statistics struct {
	Events                 []StatisticsEvent
	Tasks                  []StatisticsTask
	SolvedAll, SolvedAllOf int64
}

// StatisticsScope says which events the caller may see the results of, and how many teams the others have to hold
// together to be counted.
type StatisticsScope struct {
	AllEvents bool
	Events    []uuid.UUID
	MinTeams  int64
}

// Statistics reads what the events made of the module.
func (r *Repository) Statistics(ctx context.Context, exerciseID uuid.UUID, scope StatisticsScope) (Statistics, error) {
	eventRows, err := r.q.ListExerciseStatisticsEvents(ctx, exerciseID)
	if err != nil {
		return Statistics{}, err
	}
	visible := scope.Events
	if visible == nil {
		visible = []uuid.UUID{}
	}
	taskRows, err := r.q.ListExerciseStatisticsTasks(ctx, postgres.ListExerciseStatisticsTasksParams{ExerciseID: exerciseID,
		AllEvents: scope.AllEvents, VisibleEvents: visible, MinTeams: scope.MinTeams})
	if err != nil {
		return Statistics{}, err
	}
	all, err := r.q.GetExerciseStatisticsSolvedAll(ctx, postgres.GetExerciseStatisticsSolvedAllParams{ExerciseID: exerciseID,
		AllEvents: scope.AllEvents, VisibleEvents: visible, MinTeams: scope.MinTeams})
	if err != nil {
		return Statistics{}, err
	}
	out := Statistics{Events: make([]StatisticsEvent, 0, len(eventRows)), Tasks: make([]StatisticsTask, 0, len(taskRows)),
		SolvedAll: all.Solved, SolvedAllOf: all.Teams}
	for _, row := range eventRows {
		out.Events = append(out.Events, StatisticsEvent{ID: row.ID, Name: row.Name, StartAt: row.StartAt})
	}
	for _, row := range taskRows {
		out.Tasks = append(out.Tasks, StatisticsTask{TaskID: row.TaskID, Name: row.TaskName, Level: row.Difficulty,
			Teams: row.Teams, Solved: row.Solved, Attempts: row.Attempts, Hinted: row.Hinted,
			MedianSolveSeconds: row.MedianSolveSecs, AllTeams: row.AllTeams})
	}
	return out, nil
}
