package event

// The front page of the organisers' panel: what the event holds, what needs a hand, who came and what was done. Every
// block is read only for who may open the page it stands for; a block the caller has no right to stays nil.

import (
	"context"
	"slices"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	"github.com/cybericebox/platform/backend/internal/model"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventConfigModel "github.com/cybericebox/platform/backend/internal/model/eventConfig"
)

// overviewQueries are the reads of the front page.
type overviewQueries interface {
	GetEventOverviewNumbers(context.Context, uuid.UUID) (postgres.GetEventOverviewNumbersRow, error)
	ListEventOverviewHintsOff(context.Context, uuid.UUID) ([]postgres.ListEventOverviewHintsOffRow, error)
	ListEventOverviewModuleNames(context.Context, postgres.ListEventOverviewModuleNamesParams) ([]postgres.ListEventOverviewModuleNamesRow, error)
	ListEventOverviewViolations(context.Context, uuid.UUID) ([]postgres.ListEventOverviewViolationsRow, error)
	ListEventOverviewIdleTeams(context.Context, postgres.ListEventOverviewIdleTeamsParams) ([]postgres.ListEventOverviewIdleTeamsRow, error)
	ListEventOverviewNewPeople(context.Context, uuid.UUID) ([]postgres.ListEventOverviewNewPeopleRow, error)
	ListEventOverviewAnswers(context.Context, uuid.UUID) ([]postgres.ListEventOverviewAnswersRow, error)
}

const (
	// overviewIdle is how long a team decides nothing before the organisers are told.
	overviewIdle = 24 * time.Hour
	// overviewList is how many names a warning gives, and overviewRows how many lines a feed has.
	overviewList = 3
	overviewRows = 5
)

// OverviewRights say which pages the caller may open.
type OverviewRights struct {
	// Participants and Teams: the lists of people; Modules: the modules of the event; Showing: what participants see of
	// the tasks; Organisers, Pages, Attempts, Cases, Results, Journal: the pages of those names.
	Participants, Teams, Modules, Showing, Organisers, Pages, Attempts, Cases, Results, Journal bool
	// JuryOnly: a juror who decides no attempts is told of the reports tied to a case only, as their list shows.
	JuryOnly bool
}

type (
	OverviewView struct {
		Numbers                   OverviewNumbers
		Attention                 OverviewAttention
		ResultsSeenByParticipants *bool
		NewPeople                 []OverviewNews
		Top                       []OverviewPlace
		Recent                    []OverviewDone
	}
	OverviewNumbers struct {
		Participants, Teams, Modules, Tasks, Organisers, Pages, Solves, Answers *int64
	}
	OverviewAttention struct {
		ModulesNoShowing *OverviewNames
		TasksHintsOff    *OverviewNames
		Violations       *OverviewViolations
		Reports          *OverviewReports
		TeamsIdle        *OverviewTeams
	}
	OverviewNames struct {
		Count int64
		Names []string
	}
	OverviewViolations struct {
		Count    int64
		Rule     string
		TeamName string
		CaseID   *uuid.UUID
	}
	OverviewReports struct {
		Count    int64
		TeamName string
		At       *time.Time
		ReportID *uuid.UUID
	}
	OverviewTeams struct {
		Count   int64
		Names   []string
		TeamIDs []uuid.UUID
	}
	// OverviewNews: Kind is participants, team_created, captain_changed or team_changed.
	OverviewNews struct {
		At       time.Time
		Kind     string
		TeamName string
		Count    int64
	}
	OverviewPlace struct {
		Rank   int32
		TeamID uuid.UUID
		Name   string
		Points int64
	}
	// OverviewDone: Kind is solve, wrong_answer or an action of the journal.
	OverviewDone struct {
		At         time.Time
		Kind       string
		TeamName   string
		ObjectName string
		Count      int64
	}
)

// GetManagerOverview is GET manage/overview for one caller.
func (u *EventUseCase) GetManagerOverview(ctx context.Context, eventID uuid.UUID, may OverviewRights) (OverviewView, error) {
	var view OverviewView
	e, err := u.events.GetByID(ctx, eventID)
	if err != nil {
		return view, eventModel.ErrEventNotFound.WithError(err).Err()
	}
	config, err := u.configs.Get(ctx, eventID)
	if err != nil {
		return view, model.ErrPlatform.WithError(err).WithMessage("Failed to get event config").Err()
	}
	individual := config.Participation != nil && *config.Participation == eventConfigModel.ParticipationIndividual
	now := time.Now()
	for _, read := range []func() error{
		func() error { return u.overviewNumbers(ctx, eventID, may, individual, &view.Numbers) },
		func() error { return u.overviewAttention(ctx, e, may, now, &view.Attention) },
		func() error { return u.overviewPeople(ctx, eventID, may, &view) },
		func() error { return u.overviewResults(ctx, eventID, may, &view) },
		func() error { return u.overviewRecent(ctx, eventID, may, &view) },
	} {
		if err = read(); err != nil {
			return OverviewView{}, err
		}
	}
	return view, nil
}

func overviewFailure(err error) error {
	return model.ErrPlatform.WithError(err).WithMessage("Failed to read the front page of the event").Err()
}

func (u *EventUseCase) overviewNumbers(ctx context.Context, eventID uuid.UUID, may OverviewRights, individual bool, out *OverviewNumbers) error {
	row, err := u.repo.GetEventOverviewNumbers(ctx, eventID)
	if err != nil {
		return overviewFailure(err)
	}
	show := func(allowed bool, number int64) *int64 {
		if !allowed {
			return nil
		}
		return &number
	}
	*out = OverviewNumbers{
		Participants: show(may.Participants, row.Participants), Teams: show(may.Teams && !individual, row.Teams),
		Modules: show(may.Modules, row.Modules), Tasks: show(may.Modules, row.Tasks), Organisers: show(may.Organisers, row.Organisers),
		Pages: show(may.Pages, row.Pages), Solves: show(may.Attempts, row.Solves), Answers: show(may.Attempts, row.Answers),
	}
	return nil
}

func (u *EventUseCase) overviewAttention(ctx context.Context, e eventModel.Event, may OverviewRights, now time.Time, out *OverviewAttention) error {
	if may.Showing {
		showing, err := u.GetModuleShowing(ctx, e.ID)
		if err != nil {
			return err
		}
		out.ModulesNoShowing = &OverviewNames{Count: int64(len(showing.Unscheduled)), Names: []string{}}
		if len(showing.Unscheduled) > 0 {
			modules, err := u.repo.ListEventOverviewModuleNames(ctx, postgres.ListEventOverviewModuleNamesParams{EventID: e.ID, Ids: showing.Unscheduled})
			if err != nil {
				return overviewFailure(err)
			}
			for _, module := range modules[:min(len(modules), overviewList)] {
				out.ModulesNoShowing.Names = append(out.ModulesNoShowing.Names, module.Name)
			}
		}
		hints, err := u.repo.ListEventOverviewHintsOff(ctx, e.ID)
		if err != nil {
			return overviewFailure(err)
		}
		out.TasksHintsOff = &OverviewNames{Names: []string{}}
		for _, task := range hints {
			out.TasksHintsOff.Count = task.Total
			out.TasksHintsOff.Names = append(out.TasksHintsOff.Names, task.Name)
		}
	}
	if may.Cases {
		if err := u.overviewCases(ctx, e.ID, out); err != nil {
			return err
		}
	}
	if may.Cases {
		reports, total, err := u.ListFairPlayReportsPage(ctx, e.ID, FairPlayTableQuery{Page: 1, PageSize: 1, Statuses: []string{"open"}, Sort: TableSort{Key: "created", Desc: true}, JuryView: may.JuryOnly})
		if err != nil {
			return err
		}
		out.Reports = &OverviewReports{Count: total}
		if len(reports) > 0 {
			out.Reports.TeamName, out.Reports.At, out.Reports.ReportID = reports[0].TeamName, &reports[0].CreatedAt, &reports[0].ID
		}
	}
	// Idle teams matter only while the event runs, and only once it has run that long.
	if may.Teams && may.Attempts {
		out.TeamsIdle = &OverviewTeams{Names: []string{}, TeamIDs: []uuid.UUID{}}
		since := now.Add(-overviewIdle)
		if e.Lifecycle.Status(now) != eventModel.LifecycleStarted || e.Lifecycle.StartAt.IsZero() || e.Lifecycle.StartAt.After(since) {
			return nil
		}
		teams, err := u.repo.ListEventOverviewIdleTeams(ctx, postgres.ListEventOverviewIdleTeamsParams{EventID: e.ID, Since: since})
		if err != nil {
			return overviewFailure(err)
		}
		for _, team := range teams {
			out.TeamsIdle.Count = team.Total
			out.TeamsIdle.Names = append(out.TeamsIdle.Names, team.Name)
			out.TeamsIdle.TeamIDs = append(out.TeamsIdle.TeamIDs, team.ID)
		}
	}
	return nil
}

func (u *EventUseCase) overviewCases(ctx context.Context, eventID uuid.UUID, out *OverviewAttention) error {
	cases, err := u.repo.ListEventOverviewViolations(ctx, eventID)
	if err != nil {
		return overviewFailure(err)
	}
	out.Violations = &OverviewViolations{}
	if len(cases) > 0 {
		out.Violations = &OverviewViolations{Count: cases[0].Total, Rule: cases[0].Rule, TeamName: cases[0].TeamName, CaseID: &cases[0].ID}
	}
	return nil
}

func (u *EventUseCase) overviewPeople(ctx context.Context, eventID uuid.UUID, may OverviewRights, view *OverviewView) error {
	if !may.Participants {
		return nil
	}
	rows, err := u.repo.ListEventOverviewNewPeople(ctx, eventID)
	if err != nil {
		return overviewFailure(err)
	}
	view.NewPeople = []OverviewNews{}
	for _, row := range rows {
		view.NewPeople = append(view.NewPeople, OverviewNews{At: row.At, Kind: row.Kind, TeamName: row.TeamName, Count: row.Number})
	}
	return nil
}

func (u *EventUseCase) overviewResults(ctx context.Context, eventID uuid.UUID, may OverviewRights, view *OverviewView) error {
	if !may.Results {
		return nil
	}
	results, err := u.GetManageResults(ctx, eventID)
	if err != nil {
		return err
	}
	seen := results.ParticipantsSee
	view.ResultsSeenByParticipants = &seen
	view.Top = []OverviewPlace{}
	for _, team := range results.Teams {
		if len(view.Top) == overviewList {
			break
		}
		if team.Rank != nil && team.Solved > 0 {
			view.Top = append(view.Top, OverviewPlace{Rank: *team.Rank, TeamID: team.TeamID, Name: team.Name, Points: int64(team.Points)})
		}
	}
	return nil
}

func (u *EventUseCase) overviewRecent(ctx context.Context, eventID uuid.UUID, may OverviewRights, view *OverviewView) error {
	if !may.Journal && !may.Attempts {
		return nil
	}
	view.Recent = []OverviewDone{}
	if may.Journal {
		page, err := u.ListEventJournal(ctx, eventID, JournalFilter{}, uuid.Nil, overviewRows)
		if err != nil {
			return err
		}
		for _, entry := range page.Items {
			done := OverviewDone{At: entry.At, Kind: entry.Action, ObjectName: entry.ObjectLabel, Count: 1}
			if done.ObjectName == "" {
				done.ObjectName = page.Labels[entry.ObjectID]
			}
			if entry.ObjectType == "team" {
				done.TeamName, done.ObjectName = done.ObjectName, ""
			}
			view.Recent = append(view.Recent, done)
		}
	}
	if may.Attempts {
		answers, err := u.repo.ListEventOverviewAnswers(ctx, eventID)
		if err != nil {
			return overviewFailure(err)
		}
		for _, row := range answers {
			view.Recent = append(view.Recent, OverviewDone{At: row.At, Kind: row.Kind, TeamName: row.TeamName, ObjectName: row.TaskName, Count: row.Number})
		}
	}
	slices.SortStableFunc(view.Recent, func(a, b OverviewDone) int { return b.At.Compare(a.At) })
	view.Recent = view.Recent[:min(len(view.Recent), overviewRows)]
	return nil
}
