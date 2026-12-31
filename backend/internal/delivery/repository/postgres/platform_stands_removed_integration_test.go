package postgres_test

import (
	"context"
	"testing"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/platformStandRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	eventStandModel "github.com/cybericebox/platform/backend/internal/model/eventStand"
	labBindingModel "github.com/cybericebox/platform/backend/internal/model/labBinding"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
)

// The platform list, its status filter and every stand count say what the stand details say: the SQL rule for a
// stand whose labs are all gone answers as the Go one.
func TestPlatformStandsRemovedRuleAnswersAsTheGoRule(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	f := ltSeed(t, db, "removed")
	repo := platformStandRepo.New(db.Queries)
	if _, err := db.Queries.CreateEventTeamStand(ctx, postgres.CreateEventTeamStandParams{
		EventTeamID: f.team, EventID: f.event, Status: int16(eventStandModel.StatusCreating), Generation: 1, Now: anStart,
	}); err != nil {
		t.Fatal(err)
	}
	second := uuid.Must(uuid.NewV7())
	rtExec(t, db, `INSERT INTO event_challenges (id, event_exercise_id, task_id, order_index, points, hints_enabled, published, snapshot, created_at)
SELECT $1, event_exercise_id, $2, order_index + 1, points, hints_enabled, true, snapshot, created_at FROM event_challenges WHERE id = $3`, second, uuid.Must(uuid.NewV7()), f.challenge)

	const gone, ready, pending, failed = labBindingModel.ReadinessDestroyed, labBindingModel.ReadinessReady, labBindingModel.ReadinessPending, labBindingModel.ReadinessFailed
	for name, labs := range map[string][]labBindingModel.Readiness{
		"no labs": nil, "one gone": {gone}, "all gone": {gone, gone}, "one left ready": {gone, ready}, "pending": {pending}, "failed and gone": {failed, gone},
	} {
		rtExec(t, db, `DELETE FROM lab_bindings`)
		for i, readiness := range labs {
			rtExec(t, db, `INSERT INTO lab_bindings (id, event_id, event_team_id, event_challenge_id, lab_group_name, lab_name, readiness, created_at)
VALUES ($1, $2, $3, $4, 'g', $5, $6, $7)`, uuid.Must(uuid.NewV7()), f.event, f.team, []uuid.UUID{f.challenge, second}[i], "lab-"+string(rune('a'+i)), int16(readiness), anStart)
		}
		want, _ := eventStandModel.AfterRemoval(eventStandModel.StatusCreating, "", labs)

		rows, _, err := repo.List(ctx, platformStandRepo.Filter{Limit: 10})
		if err != nil || len(rows) != 1 || rows[0].Status != want {
			t.Fatalf("%s: list = %+v err=%v, want %s", name, rows, err, want)
		}
		for _, status := range []eventStandModel.Status{eventStandModel.StatusCreating, eventStandModel.StatusRemoved} {
			_, total, listErr := repo.List(ctx, platformStandRepo.Filter{Statuses: []eventStandModel.Status{status}, Limit: 10})
			if listErr != nil || (total == 1) != (status == want) {
				t.Fatalf("%s: filter %s total=%d err=%v, want %s", name, status, total, listErr, want)
			}
		}
		counts, err := repo.CountByStatus(ctx)
		if err != nil || len(counts) != 1 || counts[want] != 1 {
			t.Fatalf("%s: counts = %v err=%v, want %s", name, counts, err, want)
		}
		events, _, err := repo.CountByKind(ctx)
		if err != nil || len(events) != 1 || events[want] != 1 {
			t.Fatalf("%s: counts by kind = %v err=%v, want %s", name, events, err, want)
		}
		facet, err := repo.StandFacet(ctx, "status", platformStandRepo.Filter{})
		if err != nil || facet[want.String()] != 1 {
			t.Fatalf("%s: facet = %v err=%v, want %s", name, facet, err, want)
		}
	}
}
