package eventAnalytics

import (
	"time"

	"github.com/gofrs/uuid"

	eventAnalyticsUseCase "github.com/cybericebox/platform/backend/internal/useCase/eventAnalytics"
)

type (
	// storyResponse is the report page.
	storyResponse struct {
		// Final: the event is over; the files can be made.
		Final       bool                `json:"Final"`
		RefreshedAt time.Time           `json:"RefreshedAt"`
		StartAt     time.Time           `json:"StartAt"`
		FinishAt    *time.Time          `json:"FinishAt"`
		Totals      storyTotalsResponse `json:"Totals"`
		// BucketMinutes is the width of one item of Buckets.
		BucketMinutes int64                 `json:"BucketMinutes"`
		Buckets       []storyBucketResponse `json:"Buckets"`
		LeaderChanges int64                 `json:"LeaderChanges"`
		Moments       []storyMomentResponse `json:"Moments"`
		Tasks         []storyTaskResponse   `json:"Tasks"`
		Teams         []storyTeamResponse   `json:"Teams"`
		Cells         []storyCellResponse   `json:"Cells"`
		// PeopleHidden: the viewer may not see people; TopParticipants is empty then.
		PeopleHidden    bool                       `json:"PeopleHidden"`
		TopParticipants []storyParticipantResponse `json:"TopParticipants"`
		Hints           *storyHintsResponse        `json:"Hints"`
		Stands          *storyStandsResponse       `json:"Stands"`
	}

	storyTotalsResponse struct {
		Teams        int64      `json:"Teams"`
		Registered   int64      `json:"Registered"`
		InTeams      int64      `json:"InTeams"`
		Entered      int64      `json:"Entered"`
		Scored       int64      `json:"Scored"`
		Tasks        int64      `json:"Tasks"`
		SolvedTasks  int64      `json:"SolvedTasks"`
		Solves       int64      `json:"Solves"`
		Answers      int64      `json:"Answers"`
		Wrong        int64      `json:"Wrong"`
		FirstSolveAt *time.Time `json:"FirstSolveAt"`
	}

	storyBucketResponse struct {
		At     time.Time `json:"At"`
		Solves int64     `json:"Solves"`
	}

	storyMomentResponse struct {
		At       time.Time `json:"At"`
		Kind     string    `json:"Kind" enums:"first_solve,first_hard,first_expert,leader,last_solve"`
		TeamName string    `json:"TeamName"`
		TaskName string    `json:"TaskName"`
		Points   int64     `json:"Points"`
	}

	storyTaskResponse struct {
		ChallengeID   uuid.UUID  `json:"ChallengeID"`
		Name          string     `json:"Name"`
		ModuleID      uuid.UUID  `json:"ModuleID"`
		ModuleName    string     `json:"ModuleName"`
		Difficulty    string     `json:"Difficulty"`
		Points        int64      `json:"Points"`
		Solved        int64      `json:"Solved"`
		Tried         int64      `json:"Tried"`
		MedianSeconds *int64     `json:"MedianSeconds"`
		FirstTeam     string     `json:"FirstTeam"`
		FirstAt       *time.Time `json:"FirstAt"`
	}

	storyTeamResponse struct {
		TeamID  uuid.UUID `json:"TeamID"`
		Name    string    `json:"Name"`
		Rank    int64     `json:"Rank"`
		Points  int64     `json:"Points"`
		Solved  int64     `json:"Solved"`
		Members int64     `json:"Members"`
	}

	storyCellResponse struct {
		TeamID      uuid.UUID `json:"TeamID"`
		ChallengeID uuid.UUID `json:"ChallengeID"`
		Solved      bool      `json:"Solved"`
	}

	storyParticipantResponse struct {
		Name     string `json:"Name"`
		TeamName string `json:"TeamName"`
		Points   int64  `json:"Points"`
		Solves   int64  `json:"Solves"`
	}

	storyHintsResponse struct {
		Opened      int64                `json:"Opened"`
		SolvedAfter int64                `json:"SolvedAfter"`
		ByTask      []storyCountResponse `json:"ByTask"`
	}

	storyCountResponse struct {
		Name  string `json:"Name"`
		Count int64  `json:"Count"`
	}

	storyStandsResponse struct {
		Deployed int64 `json:"Deployed"`
		Failures int64 `json:"Failures"`
	}
)

func toStoryResponse(v eventAnalyticsUseCase.StoryView, people bool) storyResponse {
	t := v.Totals
	out := storyResponse{
		Final: v.Final, RefreshedAt: v.RefreshedAt, StartAt: v.StartAt, FinishAt: v.FinishAt,
		Totals: storyTotalsResponse{Teams: t.Teams, Registered: t.Registered, InTeams: t.InTeams, Entered: t.Entered, Scored: t.Scored,
			Tasks: t.Tasks, SolvedTasks: t.SolvedTasks, Solves: t.Solves, Answers: t.Answers, Wrong: t.Wrong, FirstSolveAt: t.FirstSolveAt},
		BucketMinutes: v.BucketMinutes, LeaderChanges: v.LeaderChanges,
		Buckets: make([]storyBucketResponse, 0, len(v.Buckets)), Moments: make([]storyMomentResponse, 0, len(v.Moments)),
		Tasks: make([]storyTaskResponse, 0, len(v.Tasks)), Teams: make([]storyTeamResponse, 0, len(v.Teams)),
		Cells: make([]storyCellResponse, 0, len(v.Cells)), PeopleHidden: !people, TopParticipants: []storyParticipantResponse{},
	}
	for _, b := range v.Buckets {
		out.Buckets = append(out.Buckets, storyBucketResponse{At: b.At, Solves: b.Solves})
	}
	for _, m := range v.Moments {
		out.Moments = append(out.Moments, storyMomentResponse{At: m.At, Kind: m.Kind, TeamName: m.TeamName, TaskName: m.TaskName, Points: m.Points})
	}
	for _, task := range v.Tasks {
		out.Tasks = append(out.Tasks, storyTaskResponse{ChallengeID: task.ChallengeID, Name: task.Name, ModuleID: task.ModuleID, ModuleName: task.ModuleName,
			Difficulty: task.Difficulty, Points: task.Points, Solved: task.Solved, Tried: task.Tried, MedianSeconds: task.MedianSeconds, FirstTeam: task.FirstTeam, FirstAt: task.FirstAt})
	}
	for _, team := range v.Teams {
		out.Teams = append(out.Teams, storyTeamResponse{TeamID: team.TeamID, Name: team.Name, Rank: team.Rank, Points: team.Points, Solved: team.Solved, Members: team.Members})
	}
	for _, c := range v.Cells {
		out.Cells = append(out.Cells, storyCellResponse{TeamID: c.TeamID, ChallengeID: c.ChallengeID, Solved: c.Solved})
	}
	if people {
		for _, p := range v.Participants {
			out.TopParticipants = append(out.TopParticipants, storyParticipantResponse{Name: p.Name, TeamName: p.TeamName, Points: p.Points, Solves: p.Solves})
		}
	}
	if v.Hints != nil {
		hints := &storyHintsResponse{Opened: v.Hints.Opened, SolvedAfter: v.Hints.SolvedAfter, ByTask: make([]storyCountResponse, 0, len(v.Hints.ByTask))}
		for _, row := range v.Hints.ByTask {
			hints.ByTask = append(hints.ByTask, storyCountResponse{Name: row.Name, Count: row.Count})
		}
		out.Hints = hints
	}
	if v.Stands != nil {
		out.Stands = &storyStandsResponse{Deployed: v.Stands.Deployed, Failures: v.Stands.Failures}
	}
	return out
}
