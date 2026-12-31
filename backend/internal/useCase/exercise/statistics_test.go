package exercise

import (
	"testing"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/exerciseRepo"
)

func TestShapeStatistics(t *testing.T) {
	now := time.Date(2026, 6, 1, 0, 0, 0, 0, time.UTC)
	own, foreign, next := uuid.Must(uuid.NewV4()), uuid.Must(uuid.NewV4()), uuid.Must(uuid.NewV4())
	read := exerciseRepo.Statistics{
		Events: []exerciseRepo.StatisticsEvent{
			{ID: next, Name: "next", StartAt: now.Add(time.Hour)},
			{ID: foreign, Name: "foreign", StartAt: now.Add(-time.Hour)},
			{ID: own, Name: "own", StartAt: now.Add(-48 * time.Hour)},
		},
		Tasks: []exerciseRepo.StatisticsTask{
			{Name: "four teams", Teams: 4, Solved: 3, Attempts: 9, MedianSolveSeconds: 60, AllTeams: 6},
			{Name: "five teams", Teams: 5, Solved: 5, Attempts: 5, MedianSolveSeconds: -1, AllTeams: 6},
		},
		SolvedAll: 2, SolvedAllOf: 4,
	}
	got := shapeStatistics(read, rights.Scopes{Events: []uuid.UUID{own}}, now)

	if got.Events != 3 || got.Teams != 6 || got.OtherEvents != 2 {
		t.Fatalf("events, teams, others = %d, %d, %d", got.Events, got.Teams, got.OtherEvents)
	}
	if len(got.EventList) != 1 || got.EventList[0].Name != "own" {
		t.Fatalf("a foreign event is named: %v", got.EventList)
	}
	if got.LastUsedAt == nil || !got.LastUsedAt.Equal(now.Add(-time.Hour)) {
		t.Fatalf("last used = %v, want the newest started event", got.LastUsedAt)
	}
	if got.SolvedAll != nil || got.SolvedAllOf != nil {
		t.Errorf("solved all is told of four teams")
	}
	if few := got.Tasks[0]; few.Shown || few.Teams != 0 || few.Solved != 0 || few.Attempts != 0 || few.MedianSolveSeconds != nil {
		t.Errorf("figures of a task under the threshold are told: %+v", few)
	}
	if five := got.Tasks[1]; !five.Shown || five.Solved != 5 || five.MedianSolveSeconds != nil {
		t.Errorf("five teams: %+v", five)
	}
	read.SolvedAllOf = 5
	all := shapeStatistics(read, rights.Scopes{All: true}, now)
	if len(all.EventList) != 3 || all.OtherEvents != 0 || all.SolvedAll == nil || *all.SolvedAll != 2 || *all.SolvedAllOf != 5 {
		t.Errorf("who sees every event sees every name and the figure of five teams: %+v", all)
	}
}
