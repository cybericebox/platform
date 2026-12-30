package eventAnalytics

import (
	"context"
	"sort"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventAnalyticsRepo"
	"github.com/cybericebox/platform/backend/internal/model"
	eventAnalyticsModel "github.com/cybericebox/platform/backend/internal/model/eventAnalytics"
)

// teamActionsLimit is how many of a team's latest actions its block lists.
const teamActionsLimit = 20

// TeamStore is the statement port of "Teams".
type TeamStore interface {
	Teams(ctx context.Context, eventID uuid.UUID, teamID *uuid.UUID) ([]eventAnalyticsRepo.TeamStats, error)
	TeamTasks(ctx context.Context, eventID, teamID uuid.UUID) ([]eventAnalyticsRepo.TeamTask, error)
	TeamMembers(ctx context.Context, eventID, teamID uuid.UUID) ([]eventAnalyticsRepo.TeamMember, error)
	TeamActions(ctx context.Context, eventID, teamID uuid.UUID, limit int32) ([]eventAnalyticsRepo.TeamAction, error)
}

type (
	TeamRowView struct {
		TeamID uuid.UUID
		Name   string
		// LastActionAt is nil while the team has done nothing.
		LastActionAt *time.Time
		Solved       int64
		Tasks        int64
		Wrong        int64
		Hints        int64
		// Hidden: a hidden team, listed and marked.
		Hidden bool
	}

	TeamsView struct {
		Teams []TeamRowView
		// Final: the event is over, nothing changes any more.
		Final bool
	}

	TeamModuleView struct {
		ModuleID uuid.UUID
		Name     string
		Solved   int64
		Tasks    int64
	}

	// TeamStuckView is a task the team answered wrongly and has not solved.
	TeamStuckView struct {
		ChallengeID uuid.UUID
		Name        string
		Wrong       int64
		LastAt      time.Time
	}

	TeamDetailView struct {
		Team    TeamRowView
		Modules []TeamModuleView
		Stuck   []TeamStuckView
		Members []eventAnalyticsRepo.TeamMember
		Actions []eventAnalyticsRepo.TeamAction
	}
)

// GetEventAnalyticsTeams is the "Teams" report: every competing team with when it last did anything. In an
// individual event the teams are the participants.
func (u *EventAnalyticsUseCase) GetEventAnalyticsTeams(ctx context.Context, eventID uuid.UUID) (TeamsView, error) {
	e, err := u.event(ctx, eventID)
	if err != nil {
		return TeamsView{}, err
	}
	finish := e.Lifecycle.EffectiveFinishAt()
	final := finish != nil && !u.now().Before(*finish)
	return cachedReportOf(ctx, u.cache, "teams:"+eventID.String(), func(ctx context.Context) (TeamsView, error) {
		teams, err := u.store.Teams(ctx, eventID, nil)
		if err != nil {
			return TeamsView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to read the team statistics").Err()
		}
		return TeamsView{Teams: teamRows(teams), Final: final}, nil
	})
}

func teamRows(teams []eventAnalyticsRepo.TeamStats) []TeamRowView {
	rows := make([]TeamRowView, 0, len(teams))
	for _, t := range teams {
		rows = append(rows, TeamRowView{TeamID: t.TeamID, Name: t.Name, LastActionAt: t.LastActionAt, Solved: t.Solved, Tasks: t.Tasks, Wrong: t.Wrong, Hints: t.Hints, Hidden: t.Hidden})
	}
	return rows
}

// GetEventAnalyticsTeam is the block of one competing team. It holds the members' names: the caller drops them for a
// viewer who may not see people.
func (u *EventAnalyticsUseCase) GetEventAnalyticsTeam(ctx context.Context, eventID, teamID uuid.UUID) (TeamDetailView, error) {
	if _, err := u.event(ctx, eventID); err != nil {
		return TeamDetailView{}, err
	}
	return cachedReportOf(ctx, u.cache, "team:"+eventID.String()+":"+teamID.String(), func(ctx context.Context) (TeamDetailView, error) {
		fail := func(err error, what string) (TeamDetailView, error) {
			return TeamDetailView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to read " + what).Err()
		}
		teams, err := u.store.Teams(ctx, eventID, &teamID)
		if err != nil {
			return fail(err, "the team statistics")
		}
		if len(teams) == 0 {
			return TeamDetailView{}, eventAnalyticsModel.ErrEventAnalyticsTeamNotFound.Err()
		}
		tasks, err := u.store.TeamTasks(ctx, eventID, teamID)
		if err != nil {
			return fail(err, "the team tasks")
		}
		members, err := u.store.TeamMembers(ctx, eventID, teamID)
		if err != nil {
			return fail(err, "the team members")
		}
		actions, err := u.store.TeamActions(ctx, eventID, teamID, teamActionsLimit)
		if err != nil {
			return fail(err, "the team actions")
		}
		view := TeamDetailView{Team: teamRows(teams)[0], Members: members, Actions: actions}
		view.Modules, view.Stuck = teamProgress(tasks)
		return view, nil
	})
}

// teamProgress sums the tasks per module, in board order, and picks the unsolved tasks with wrong answers, the most
// tried first.
func teamProgress(tasks []eventAnalyticsRepo.TeamTask) ([]TeamModuleView, []TeamStuckView) {
	index := map[uuid.UUID]int{}
	modules := []TeamModuleView{}
	stuck := []TeamStuckView{}
	for _, t := range tasks {
		i, ok := index[t.ModuleID]
		if !ok {
			i = len(modules)
			index[t.ModuleID] = i
			modules = append(modules, TeamModuleView{ModuleID: t.ModuleID, Name: t.ModuleName})
		}
		modules[i].Tasks++
		if t.SolvedAt != nil {
			modules[i].Solved++
		} else if t.Wrong > 0 && t.LastWrongAt != nil {
			stuck = append(stuck, TeamStuckView{ChallengeID: t.ChallengeID, Name: t.Name, Wrong: t.Wrong, LastAt: *t.LastWrongAt})
		}
	}
	sort.SliceStable(stuck, func(i, j int) bool { return stuck[i].Wrong > stuck[j].Wrong })
	return modules, stuck
}
