package eventAnalytics

import (
	"testing"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventAnalyticsRepo"
)

func TestComposeStory(t *testing.T) {
	start := time.Date(2026, 3, 1, 10, 0, 0, 0, time.UTC)
	at := func(m int) time.Time { return start.Add(time.Duration(m) * time.Minute) }
	ptr := func(m int) *time.Time { v := at(m); return &v }
	id := func() uuid.UUID { return uuid.Must(uuid.NewV7()) }
	blue, red, hidden := id(), id(), id()
	easy, hard, person := id(), id(), id()
	view := StoryView{StartAt: start, FinishAt: ptr(120), Final: true}
	composeStory(&view,
		[]eventAnalyticsRepo.Challenge{{ID: easy, Name: "Web", Difficulty: "easy", Points: 100}, {ID: hard, Name: "Rev", Difficulty: "hard", Points: 300}},
		[]eventAnalyticsRepo.StoryTeamTask{
			{TeamID: blue, ChallengeID: easy, Answers: 2, Wrong: 1, SolvedAt: ptr(10), OpenedAt: ptr(4), Points: 100, SolverID: person, SolverName: "Olena"},
			{TeamID: red, ChallengeID: easy, Answers: 1, SolvedAt: ptr(20), OpenedAt: ptr(0), Points: 100},
			{TeamID: red, ChallengeID: hard, Answers: 3, Wrong: 2, SolvedAt: ptr(30), Points: 300, Hints: 1, HintsBeforeSolve: 1},
			// Not in the ranking: nothing of it counts.
			{TeamID: hidden, ChallengeID: hard, Answers: 9, SolvedAt: ptr(1), Points: 300},
		},
		[]eventAnalyticsRepo.ReportTeam{{TeamID: red, Name: "Red", Points: 400, Solved: 2}, {TeamID: blue, Name: "Blue", Points: 100, Solved: 1}},
		[]eventAnalyticsRepo.ScoreEvent{{TeamID: blue, At: at(10), Points: 100}, {TeamID: red, At: at(20), Points: 100}, {TeamID: red, At: at(30), Points: 300}},
		at(500))

	totals := view.Totals
	if totals.Teams != 2 || totals.Tasks != 2 || totals.SolvedTasks != 2 || totals.Solves != 3 || totals.Answers != 6 || totals.Wrong != 3 || totals.FirstSolveAt == nil || !totals.FirstSolveAt.Equal(at(10)) {
		t.Fatalf("totals: %+v", totals)
	}
	if view.LeaderChanges != 1 {
		t.Fatalf("leader changes = %d", view.LeaderChanges)
	}
	kinds := []string{}
	for _, m := range view.Moments {
		kinds = append(kinds, m.Kind+" "+m.TeamName)
	}
	want := []string{"first_solve Blue", "first_hard Red", "last_solve Red", "leader Red"}
	if len(kinds) != len(want) {
		t.Fatalf("moments: %v", kinds)
	}
	web := view.Tasks[0]
	if web.Solved != 2 || web.Tried != 2 || web.FirstTeam != "Blue" || web.MedianSeconds == nil || *web.MedianSeconds != (6*60+20*60)/2 {
		t.Fatalf("task: %+v", web)
	}
	if view.Tasks[1].MedianSeconds != nil || view.Tasks[1].Solved != 1 {
		t.Fatalf("hard task: %+v", view.Tasks[1])
	}
	if len(view.Participants) != 1 || view.Participants[0].Name != "Olena" || view.Participants[0].TeamName != "Blue" || view.Participants[0].Points != 100 {
		t.Fatalf("participants: %+v", view.Participants)
	}
	if view.Hints == nil || view.Hints.Opened != 1 || view.Hints.SolvedAfter != 1 || view.Hints.ByTask[0].Name != "Rev" {
		t.Fatalf("hints: %+v", view.Hints)
	}
	if view.BucketMinutes != 5 || len(view.Buckets) != 24 || view.Buckets[2].Solves != 1 || view.Buckets[4].Solves != 1 || view.Buckets[6].Solves != 1 {
		t.Fatalf("buckets: %d %+v", view.BucketMinutes, view.Buckets)
	}
}
