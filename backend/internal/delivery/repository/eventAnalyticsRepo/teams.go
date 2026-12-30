package eventAnalyticsRepo

import (
	"context"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
)

// TeamQueries are the statements of the "Teams" report.
type TeamQueries interface {
	ListEventAnalyticsTeamStats(context.Context, postgres.ListEventAnalyticsTeamStatsParams) ([]postgres.ListEventAnalyticsTeamStatsRow, error)
	ListEventAnalyticsTeamTasks(context.Context, postgres.ListEventAnalyticsTeamTasksParams) ([]postgres.ListEventAnalyticsTeamTasksRow, error)
	ListEventAnalyticsTeamMembers(context.Context, postgres.ListEventAnalyticsTeamMembersParams) ([]postgres.ListEventAnalyticsTeamMembersRow, error)
	ListEventAnalyticsTeamActions(context.Context, postgres.ListEventAnalyticsTeamActionsParams) ([]postgres.ListEventAnalyticsTeamActionsRow, error)
}

type (
	// TeamStats is one competing team's row.
	TeamStats struct {
		TeamID uuid.UUID
		Name   string
		Solved int64
		Tasks  int64
		Wrong  int64
		Hints  int64
		// Hidden: a hidden team (the organisers' one too): listed here, counted nowhere else.
		Hidden bool
		// LastActionAt is nil while the team has done nothing with tasks.
		LastActionAt *time.Time
	}

	// TeamTask is how one team stands on one task; SolvedAt and LastWrongAt are nil when there is none.
	TeamTask struct {
		ChallengeID uuid.UUID
		Name        string
		ModuleID    uuid.UUID
		ModuleName  string
		SolvedAt    *time.Time
		Wrong       int64
		LastWrongAt *time.Time
	}

	TeamMember struct {
		UserID uuid.UUID
		Name   string
		// Solved are the names of the tasks the member solved.
		Solved []string
	}

	// TeamAction is something a team did; Kind is solved, wrong, hint or opened.
	TeamAction struct {
		Kind        string
		ChallengeID uuid.UUID
		Challenge   string
		At          time.Time
	}
)

// Teams lists the competing teams; a non-nil team narrows the list to it.
func (r *Repository) Teams(ctx context.Context, eventID uuid.UUID, teamID *uuid.UUID) ([]TeamStats, error) {
	params := postgres.ListEventAnalyticsTeamStatsParams{EventID: eventID}
	if teamID != nil {
		params.TeamID = uuid.NullUUID{UUID: *teamID, Valid: true}
	}
	rows, err := r.q.ListEventAnalyticsTeamStats(ctx, params)
	if err != nil {
		return nil, err
	}
	out := make([]TeamStats, 0, len(rows))
	for _, row := range rows {
		stats := TeamStats{TeamID: row.TeamID, Name: row.TeamName, Solved: row.Solved, Tasks: row.Tasks, Wrong: row.Wrong, Hints: row.Hints, Hidden: row.Hidden}
		if row.LastActionAt.Unix() != 0 {
			at := row.LastActionAt
			stats.LastActionAt = &at
		}
		out = append(out, stats)
	}
	return out, nil
}

func (r *Repository) TeamTasks(ctx context.Context, eventID, teamID uuid.UUID) ([]TeamTask, error) {
	rows, err := r.q.ListEventAnalyticsTeamTasks(ctx, postgres.ListEventAnalyticsTeamTasksParams{EventID: eventID, TeamID: teamID})
	if err != nil {
		return nil, err
	}
	// The statement answers the epoch for "never".
	moment := func(t time.Time) *time.Time {
		if t.Unix() == 0 {
			return nil
		}
		return &t
	}
	out := make([]TeamTask, 0, len(rows))
	for _, row := range rows {
		out = append(out, TeamTask{ChallengeID: row.ChallengeID, Name: row.Name, ModuleID: row.ModuleID, ModuleName: row.ModuleName,
			SolvedAt: moment(row.SolvedAt), Wrong: row.Wrong, LastWrongAt: moment(row.LastWrongAt)})
	}
	return out, nil
}

func (r *Repository) TeamMembers(ctx context.Context, eventID, teamID uuid.UUID) ([]TeamMember, error) {
	rows, err := r.q.ListEventAnalyticsTeamMembers(ctx, postgres.ListEventAnalyticsTeamMembersParams{EventID: eventID, TeamID: teamID})
	if err != nil {
		return nil, err
	}
	out := make([]TeamMember, 0, len(rows))
	for _, row := range rows {
		out = append(out, TeamMember{UserID: row.UserID, Name: row.Name, Solved: row.Solved})
	}
	return out, nil
}

func (r *Repository) TeamActions(ctx context.Context, eventID, teamID uuid.UUID, limit int32) ([]TeamAction, error) {
	rows, err := r.q.ListEventAnalyticsTeamActions(ctx, postgres.ListEventAnalyticsTeamActionsParams{EventID: eventID, TeamID: teamID, RowLimit: limit})
	if err != nil {
		return nil, err
	}
	out := make([]TeamAction, 0, len(rows))
	for _, row := range rows {
		out = append(out, TeamAction{Kind: row.Kind, ChallengeID: row.ChallengeID, Challenge: row.ChallengeName, At: row.At})
	}
	return out, nil
}
