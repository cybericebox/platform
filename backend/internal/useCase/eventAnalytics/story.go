package eventAnalytics

import (
	"context"
	"sort"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventAnalyticsRepo"
	"github.com/cybericebox/platform/backend/internal/model"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventAnalyticsModel "github.com/cybericebox/platform/backend/internal/model/eventAnalytics"
)

const (
	// storyBuckets is how many columns the solves over time may have at most.
	storyBuckets = 24
	// storyMoments and storyParticipants bound the chronicle and the people's table.
	storyMoments      = 8
	storyParticipants = 9
)

// Kinds of the moments of the story.
const (
	MomentFirstSolve  = "first_solve"
	MomentFirstHard   = "first_hard"
	MomentFirstExpert = "first_expert"
	MomentLeader      = "leader"
	MomentLastSolve   = "last_solve"
)

// StoryStore is the statement port of the story of the event.
type StoryStore interface {
	StoryTasks(ctx context.Context, eventID uuid.UUID) ([]eventAnalyticsRepo.Challenge, error)
	StoryTeamTasks(ctx context.Context, eventID uuid.UUID) ([]eventAnalyticsRepo.StoryTeamTask, error)
	StoryPeople(ctx context.Context, eventID uuid.UUID) (eventAnalyticsRepo.StoryPeople, error)
}

type (
	// StoryView is the story of the event: the report page and the reports made of it. It holds the participants'
	// names: the caller drops them for a viewer who may not see people.
	StoryView struct {
		EventName string
		// Final: the event is over, nothing changes any more.
		Final bool
		// Individual: the event is played one by one, a team is a participant.
		Individual  bool
		RefreshedAt time.Time
		StartAt     time.Time
		FinishAt    *time.Time
		Totals      StoryTotalsView
		// BucketMinutes is the width of one column of Buckets.
		BucketMinutes int64
		Buckets       []StoryBucketView
		LeaderChanges int64
		Moments       []StoryMomentView
		Tasks         []StoryTaskView
		Teams         []StoryTeamView
		Cells         []StoryCellView
		Solves        []StorySolveView
		Participants  []StoryParticipantView
		// Hints is nil when nobody opened one; Stands when the event has no infrastructure.
		Hints  *StoryHintsView
		Stands *StoryStandsView
	}

	StoryTotalsView struct {
		Teams, Registered, InTeams, Entered, Scored int64
		Tasks, SolvedTasks, Solves, Answers, Wrong  int64
		FirstSolveAt                                *time.Time
	}

	StoryBucketView struct {
		At     time.Time
		Solves int64
	}

	StoryMomentView struct {
		At       time.Time
		Kind     string
		TeamName string
		TaskName string
		Points   int64
	}

	StoryTaskView struct {
		ChallengeID, ModuleID        uuid.UUID
		Name, ModuleName, Difficulty string
		Points                       int64
		Solved, Tried                int64
		// MedianSeconds runs from the team's first opening of the task to its solve.
		MedianSeconds *int64
		FirstTeam     string
		FirstAt       *time.Time
	}

	StoryTeamView struct {
		TeamID                         uuid.UUID
		Name                           string
		Rank                           int64
		Points, Solved, Members, Wrong int64
		LastSolveAt                    *time.Time
	}

	StoryCellView struct {
		TeamID, ChallengeID uuid.UUID
		Solved              bool
	}

	// StorySolveView is one accepted solve, oldest first.
	StorySolveView struct {
		At                             time.Time
		TeamName, TaskName, ModuleName string
		SolverID                       uuid.UUID
		SolverName                     string
		Points                         int64
	}

	StoryParticipantView struct {
		Name, TeamName string
		Points, Solves int64
	}

	StoryHintsView struct {
		Opened, SolvedAfter int64
		ByTask              []StoryCountView
	}

	StoryCountView struct {
		Name  string
		Count int64
	}

	StoryStandsView struct{ Deployed, Failures int64 }
)

// GetEventAnalyticsStory is the story of the event, while it runs too.
func (u *EventAnalyticsUseCase) GetEventAnalyticsStory(ctx context.Context, eventID uuid.UUID) (StoryView, error) {
	e, err := u.event(ctx, eventID)
	if err != nil {
		return StoryView{}, err
	}
	return cachedReportOf(ctx, u.cache, "story:"+eventID.String(), func(ctx context.Context) (StoryView, error) {
		return u.loadStory(ctx, e)
	})
}

func (u *EventAnalyticsUseCase) loadStory(ctx context.Context, e eventModel.Event) (StoryView, error) {
	fail := func(err error, what string) (StoryView, error) {
		return StoryView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to read " + what).Err()
	}
	now := u.now()
	finish := e.Lifecycle.EffectiveFinishAt()
	view := StoryView{
		EventName: e.Name, RefreshedAt: now, StartAt: e.Lifecycle.StartAt, FinishAt: finish,
		Final: finish != nil && !now.Before(*finish),
	}
	tasks, err := u.store.StoryTasks(ctx, e.ID)
	if err != nil {
		return fail(err, "event tasks")
	}
	work, err := u.store.StoryTeamTasks(ctx, e.ID)
	if err != nil {
		return fail(err, "the teams' work")
	}
	ranking, err := u.store.ReportRanking(ctx, e.ID)
	if err != nil {
		return fail(err, "event ranking")
	}
	people, err := u.store.StoryPeople(ctx, e.ID)
	if err != nil {
		return fail(err, "event participants")
	}
	ids := make([]uuid.UUID, 0, len(ranking))
	for _, t := range ranking {
		ids = append(ids, t.TeamID)
	}
	scores, err := u.store.ScoreEvents(ctx, e.ID, ids)
	if err != nil {
		return fail(err, "score changes")
	}
	composeStory(&view, tasks, work, ranking, scores, now)
	view.Totals.Registered, view.Totals.InTeams, view.Totals.Entered, view.Totals.Scored = people.Registered, people.InTeams, people.Entered, people.Scored
	if e.InfrastructureAllowed {
		period, perr := eventAnalyticsModel.NewPeriod(nil, nil, e.Lifecycle.StartAt, finish, now)
		if perr == nil {
			stands, serr := u.loadStands(ctx, e.ID, period)
			if serr != nil {
				return StoryView{}, serr
			}
			view.Stands = &StoryStandsView{Deployed: stands.Summary.Teams - stands.Summary.NotDeployed, Failures: stands.Summary.Failures}
		}
	}
	return view, nil
}

// composeStory counts everything that comes from the tasks, the teams' work and the score changes.
func composeStory(view *StoryView, tasks []eventAnalyticsRepo.Challenge, work []eventAnalyticsRepo.StoryTeamTask,
	ranking []eventAnalyticsRepo.ReportTeam, scores []eventAnalyticsRepo.ScoreEvent, now time.Time) {
	teamName := make(map[uuid.UUID]string, len(ranking))
	wrong := map[uuid.UUID]int64{}
	view.Individual = len(ranking) > 0 && ranking[0].Individual
	for i, t := range ranking {
		teamName[t.TeamID] = t.Name
		rank := int64(i + 1)
		if i > 0 && ranking[i-1].Points == t.Points && sameInstant(ranking[i-1].LastSolveAt, t.LastSolveAt) {
			rank = view.Teams[i-1].Rank
		}
		view.Teams = append(view.Teams, StoryTeamView{TeamID: t.TeamID, Name: t.Name, Rank: rank, Points: t.Points, Solved: t.Solved, Members: t.MemberCount, LastSolveAt: t.LastSolveAt})
	}
	index := make(map[uuid.UUID]int, len(tasks))
	for i, t := range tasks {
		index[t.ID] = i
		view.Tasks = append(view.Tasks, StoryTaskView{ChallengeID: t.ID, ModuleID: t.ModuleID, Name: t.Name, ModuleName: t.ModuleName, Difficulty: t.Difficulty, Points: int64(t.Points)})
	}

	type solve struct {
		at   time.Time
		team uuid.UUID
		task int
		work eventAnalyticsRepo.StoryTeamTask
	}
	var solves []solve
	durations := make([][]int64, len(tasks))
	persons := map[uuid.UUID]*StoryParticipantView{}
	hintsByTask := make([]int64, len(tasks))
	hints := StoryHintsView{}
	for _, w := range work {
		i, ok := index[w.ChallengeID]
		if !ok {
			continue
		}
		if _, competing := teamName[w.TeamID]; !competing {
			continue
		}
		task := &view.Tasks[i]
		view.Totals.Answers += w.Answers
		view.Totals.Wrong += w.Wrong
		wrong[w.TeamID] += w.Wrong
		if w.Hints > 0 {
			hints.Opened += w.Hints
			hints.SolvedAfter += w.HintsBeforeSolve
			hintsByTask[i] += w.Hints
		}
		if w.Answers == 0 && w.SolvedAt == nil {
			continue
		}
		task.Tried++
		view.Cells = append(view.Cells, StoryCellView{TeamID: w.TeamID, ChallengeID: w.ChallengeID, Solved: w.SolvedAt != nil})
		if w.SolvedAt == nil {
			continue
		}
		task.Solved++
		view.Totals.Solves++
		solves = append(solves, solve{at: *w.SolvedAt, team: w.TeamID, task: i, work: w})
		if w.OpenedAt != nil && !w.OpenedAt.After(*w.SolvedAt) {
			durations[i] = append(durations[i], int64(w.SolvedAt.Sub(*w.OpenedAt).Seconds()))
		}
		if w.SolverID != uuid.Nil {
			p := persons[w.SolverID]
			if p == nil {
				p = &StoryParticipantView{Name: w.SolverName, TeamName: teamName[w.TeamID]}
				persons[w.SolverID] = p
			}
			p.Points += w.Points
			p.Solves++
		}
	}
	for i := range view.Teams {
		view.Teams[i].Wrong = wrong[view.Teams[i].TeamID]
	}
	view.Totals.Teams, view.Totals.Tasks = int64(len(ranking)), int64(len(tasks))
	sort.Slice(solves, func(i, j int) bool {
		if !solves[i].at.Equal(solves[j].at) {
			return solves[i].at.Before(solves[j].at)
		}
		return solves[i].task < solves[j].task
	})
	var moments []StoryMomentView
	moment := func(kind string, s solve) {
		t := view.Tasks[s.task]
		moments = append(moments, StoryMomentView{At: s.at, Kind: kind, TeamName: teamName[s.team], TaskName: t.Name, Points: t.Points})
	}
	for _, s := range solves {
		t := view.Tasks[s.task]
		view.Solves = append(view.Solves, StorySolveView{At: s.at, TeamName: teamName[s.team], TaskName: t.Name, ModuleName: t.ModuleName,
			SolverID: s.work.SolverID, SolverName: s.work.SolverName, Points: s.work.Points})
	}
	firstOfLevel := map[string]bool{}
	for n, s := range solves {
		task := &view.Tasks[s.task]
		if task.FirstAt == nil {
			at := s.at
			task.FirstAt, task.FirstTeam = &at, teamName[s.team]
		}
		if n == 0 {
			at := s.at
			view.Totals.FirstSolveAt = &at
			moment(MomentFirstSolve, s)
		}
		switch level := task.Difficulty; level {
		case "hard", "expert":
			if !firstOfLevel[level] {
				firstOfLevel[level] = true
				if level == "hard" {
					moment(MomentFirstHard, s)
				} else {
					moment(MomentFirstExpert, s)
				}
			}
		}
	}
	if len(solves) > 1 && view.Final {
		moment(MomentLastSolve, solves[len(solves)-1])
	}
	for i := range view.Tasks {
		if view.Tasks[i].Solved > 0 {
			view.Totals.SolvedTasks++
		}
		if d := durations[i]; len(d) > 0 {
			sort.Slice(d, func(a, b int) bool { return d[a] < d[b] })
			median := d[len(d)/2]
			if len(d)%2 == 0 {
				median = (d[len(d)/2-1] + median) / 2
			}
			view.Tasks[i].MedianSeconds = &median
		}
	}

	changes := leaderChanges(scores)
	view.LeaderChanges = int64(len(changes))
	// The latest changes of the leader fill what the other moments left.
	for i := len(changes) - 1; i >= 0 && len(moments) < storyMoments; i-- {
		moments = append(moments, StoryMomentView{At: changes[i].At, Kind: MomentLeader, TeamName: teamName[changes[i].TeamID]})
	}
	sort.SliceStable(moments, func(i, j int) bool { return moments[i].At.Before(moments[j].At) })
	view.Moments = moments

	end := now
	if view.FinishAt != nil && view.FinishAt.Before(end) {
		end = *view.FinishAt
	}
	moment0 := make([]time.Time, 0, len(solves))
	for _, s := range solves {
		moment0 = append(moment0, s.at)
	}
	view.BucketMinutes, view.Buckets = solveBuckets(view.StartAt, end, moment0)

	for _, p := range persons {
		view.Participants = append(view.Participants, *p)
	}
	sort.Slice(view.Participants, func(i, j int) bool {
		a, b := view.Participants[i], view.Participants[j]
		if a.Points != b.Points {
			return a.Points > b.Points
		}
		if a.Solves != b.Solves {
			return a.Solves > b.Solves
		}
		return a.Name < b.Name
	})
	if len(view.Participants) > storyParticipants {
		view.Participants = view.Participants[:storyParticipants]
	}
	if hints.Opened > 0 {
		for i, n := range hintsByTask {
			if n > 0 {
				hints.ByTask = append(hints.ByTask, StoryCountView{Name: view.Tasks[i].Name, Count: n})
			}
		}
		sort.SliceStable(hints.ByTask, func(i, j int) bool { return hints.ByTask[i].Count > hints.ByTask[j].Count })
		view.Hints = &hints
	}
}

// leaderChanges are the moments a team passed the leader: the changes of score come oldest first, and a tie keeps the
// one that was there first.
func leaderChanges(scores []eventAnalyticsRepo.ScoreEvent) []eventAnalyticsRepo.ScoreEvent {
	total := map[uuid.UUID]int64{}
	var leader uuid.UUID
	var changes []eventAnalyticsRepo.ScoreEvent
	for _, s := range scores {
		total[s.TeamID] += int64(s.Points)
		best := leader
		for id, points := range total {
			if best == uuid.Nil && points > 0 || best != uuid.Nil && points > total[best] {
				best = id
			}
		}
		if best != leader {
			if leader != uuid.Nil {
				changes = append(changes, eventAnalyticsRepo.ScoreEvent{TeamID: best, At: s.At})
			}
			leader = best
		}
	}
	return changes
}

// bucketSteps are the widths a column of the solves over time may have, in minutes.
var bucketSteps = []int64{5, 10, 15, 30, 60, 120, 180, 360, 720, 1440, 2880, 10080}

// solveBuckets counts the solves in equal columns from the start to the end, narrow enough to show the course and
// wide enough to fit.
func solveBuckets(start, end time.Time, solves []time.Time) (int64, []StoryBucketView) {
	if !end.After(start) {
		return bucketSteps[0], nil
	}
	minutes := bucketSteps[len(bucketSteps)-1]
	for _, step := range bucketSteps {
		if end.Sub(start) <= time.Duration(step*storyBuckets)*time.Minute {
			minutes = step
			break
		}
	}
	width := time.Duration(minutes) * time.Minute
	n := int((end.Sub(start) + width - 1) / width)
	if n > 200 {
		n = 200
	}
	buckets := make([]StoryBucketView, n)
	for i := range buckets {
		buckets[i].At = start.Add(time.Duration(i) * width)
	}
	for _, at := range solves {
		if i := int(at.Sub(start) / width); i >= 0 && i < n {
			buckets[i].Solves++
		} else if i >= n {
			buckets[n-1].Solves++
		}
	}
	return minutes, buckets
}
