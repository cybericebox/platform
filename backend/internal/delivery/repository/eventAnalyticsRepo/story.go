package eventAnalyticsRepo

import (
	"context"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
)

// StoryQueries are the statements of the story of the event.
type StoryQueries interface {
	ListEventStoryTasks(context.Context, uuid.UUID) ([]postgres.ListEventStoryTasksRow, error)
	ListEventStoryTeamTasks(context.Context, uuid.UUID) ([]postgres.ListEventStoryTeamTasksRow, error)
	GetEventStoryPeople(context.Context, uuid.UUID) (postgres.GetEventStoryPeopleRow, error)
}

type (
	// StoryTeamTask is what one competing team did with one task.
	StoryTeamTask struct {
		TeamID, ChallengeID uuid.UUID
		Answers, Wrong      int64
		// SolvedAt and OpenedAt are nil when there is none.
		SolvedAt, OpenedAt      *time.Time
		Points                  int64
		SolverID                uuid.UUID
		SolverName              string
		Hints, HintsBeforeSolve int64
	}

	// StoryPeople counts people on the way from registration to a solve.
	StoryPeople struct{ Registered, InTeams, Entered, Scored int64 }
)

func (r *Repository) StoryTasks(ctx context.Context, eventID uuid.UUID) ([]Challenge, error) {
	rows, err := r.q.ListEventStoryTasks(ctx, eventID)
	if err != nil {
		return nil, err
	}
	out := make([]Challenge, 0, len(rows))
	for _, row := range rows {
		out = append(out, Challenge{ID: row.ChallengeID, Name: row.Name, Difficulty: row.Difficulty, Points: row.Points, ModuleID: row.ModuleID, ModuleName: row.ModuleName})
	}
	return out, nil
}

func (r *Repository) StoryTeamTasks(ctx context.Context, eventID uuid.UUID) ([]StoryTeamTask, error) {
	rows, err := r.q.ListEventStoryTeamTasks(ctx, eventID)
	if err != nil {
		return nil, err
	}
	moment := func(t time.Time) *time.Time {
		if t.Unix() == 0 {
			return nil
		}
		return &t
	}
	out := make([]StoryTeamTask, 0, len(rows))
	for _, row := range rows {
		out = append(out, StoryTeamTask{
			TeamID: row.TeamID, ChallengeID: row.ChallengeID, Answers: row.Answers, Wrong: row.Wrong,
			SolvedAt: moment(row.SolvedAt), OpenedAt: moment(row.OpenedAt), Points: row.Points,
			SolverID: row.SolverID, SolverName: row.SolverName, Hints: row.Hints, HintsBeforeSolve: row.HintsBeforeSolve,
		})
	}
	return out, nil
}

func (r *Repository) StoryPeople(ctx context.Context, eventID uuid.UUID) (StoryPeople, error) {
	row, err := r.q.GetEventStoryPeople(ctx, eventID)
	if err != nil {
		return StoryPeople{}, err
	}
	return StoryPeople{Registered: row.Registered, InTeams: row.InTeams, Entered: row.Entered, Scored: row.Scored}, nil
}
