package postgres_test

import (
	"context"
	"fmt"
	"testing"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
)

// Hidden teams and the moderators team are in no figure of a module.
func TestExerciseStatistics_CountsCompetingTeamsOnly(t *testing.T) {
	s := seedVariantStats(t, "exstats")
	ctx := context.Background()
	s.baseScenario(t)
	countedByEveryRule(t, s)
	if _, err := s.db.Pool.Exec(ctx, `UPDATE event_teams SET hidden = true WHERE name = 'two'`); err != nil {
		t.Fatal(err)
	}

	events, err := s.db.Queries.ListExerciseStatisticsEvents(ctx, s.exerciseID)
	if err != nil || len(events) != 1 {
		t.Fatalf("events = %v, %v; want the one event", events, err)
	}
	tasks, err := s.db.Queries.ListExerciseStatisticsTasks(ctx, postgres.ListExerciseStatisticsTasksParams{
		ExerciseID: s.exerciseID, AllEvents: true, VisibleEvents: []uuid.UUID{}, MinTeams: 5,
	})
	if err != nil || len(tasks) != 2 {
		t.Fatalf("tasks = %v, %v; want two", tasks, err)
	}
	// Only team one is left of those that solved: two is hidden and the moderators never count.
	var solved int64
	for _, task := range tasks {
		solved += task.Solved
	}
	if solved != 2 {
		t.Errorf("solved = %d, want 2", solved)
	}
	assertCounters(t, s.counters(t), map[string]int64{
		"v1/var0 issued": 1, "v1/var0 solved": 1, "v1/var0/task1 solved": 1, "v1/var0/task2 solved": 1,
		"v1/var1 issued": 1, "v1/var1 solved": 0,
	})
}

// An author must not read a foreign team by taking their own event away from the total: the events they may not see
// count only when those hold five teams together.
func TestExerciseStatistics_ForeignTeamsCannotBeSubtracted(t *testing.T) {
	s := seedVariantStats(t, "exforeign")
	ctx := context.Background()
	solveBoth := func(n int) {
		rows := s.assign(t, s.team(t, fmt.Sprintf("team%d", n), false), 0)
		s.solve(t, rows[0])
		s.solve(t, rows[1])
		countedByEveryRule(t, s)
	}
	// The same seeded event is read as a foreign one (nothing visible) and as the caller's own.
	read := func(visible []uuid.UUID) (teams, solved, allTeams, allSolved int64) {
		tasks, err := s.db.Queries.ListExerciseStatisticsTasks(ctx, postgres.ListExerciseStatisticsTasksParams{
			ExerciseID: s.exerciseID, VisibleEvents: visible, MinTeams: 5,
		})
		if err != nil || len(tasks) != 2 {
			t.Fatalf("tasks = %v, %v", tasks, err)
		}
		all, err := s.db.Queries.GetExerciseStatisticsSolvedAll(ctx, postgres.GetExerciseStatisticsSolvedAllParams{
			ExerciseID: s.exerciseID, VisibleEvents: visible, MinTeams: 5,
		})
		if err != nil {
			t.Fatal(err)
		}
		return tasks[0].Teams, tasks[0].Solved, all.Teams, all.Solved
	}
	for n := 1; n <= 4; n++ {
		solveBoth(n)
	}
	if teams, solved, of, all := read([]uuid.UUID{}); teams != 0 || solved != 0 || of != 0 || all != 0 {
		t.Fatalf("four foreign teams are counted: %d %d %d %d", teams, solved, of, all)
	}
	if teams, _, of, all := read([]uuid.UUID{s.eventID}); teams != 4 || of != 4 || all != 4 {
		t.Fatalf("the caller's own event: %d %d %d", teams, of, all)
	}
	solveBoth(5)
	if teams, solved, of, all := read([]uuid.UUID{}); teams != 5 || solved != 5 || of != 5 || all != 5 {
		t.Fatalf("five foreign teams: %d %d %d %d", teams, solved, of, all)
	}
}

// countedByEveryRule makes the seeded event and its teams take part in statistics.
func countedByEveryRule(t *testing.T, s *vsSeed) {
	t.Helper()
	for _, statement := range []string{
		`UPDATE events SET lifecycle_configured = true`,
		`UPDATE event_challenges SET published = true`,
		`UPDATE event_teams SET admitted_manually = true`,
	} {
		if _, err := s.db.Pool.Exec(context.Background(), statement); err != nil {
			t.Fatalf("%s: %v", statement, err)
		}
	}
}
