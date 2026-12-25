package postgres_test

import (
	"context"
	"os"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventTeamRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/exerciseRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	eventTeamModel "github.com/cybericebox/platform/backend/internal/model/eventTeam"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
)

// boardSet attaches one more exercise (a "task") to the event.
func boardSet(t *testing.T, q *postgres.Queries, eventID uuid.UUID, name string, createdAt time.Time) postgres.EventExercise {
	t.Helper()
	ctx := context.Background()
	exercises := exerciseRepo.New(q)
	exercise := mustCreateExercise(t, exercises, name)
	draft, err := exercises.ForceUpsertDraft(ctx, exercise.ID, uuid.Must(uuid.NewV7()), exerciseModel.ExerciseVersion{Variants: itVariants()}, itNow, uuid.NullUUID{})
	if err != nil {
		t.Fatalf("save exercise draft: %v", err)
	}
	link, err := q.CreateEventExercise(ctx, postgres.CreateEventExerciseParams{
		ID: uuid.Must(uuid.NewV7()), EventID: eventID, ExerciseID: exercise.ID, ExerciseVersionID: draft.ID, CreatedAt: createdAt,
	})
	if err != nil {
		t.Fatalf("attach exercise: %v", err)
	}
	return link
}

func boardChallenge(t *testing.T, q *postgres.Queries, link postgres.EventExercise, order int32, name string, points int32) postgres.EventChallenge {
	t.Helper()
	challenge, err := q.CreateEventChallenge(context.Background(), postgres.CreateEventChallengeParams{
		ID: uuid.Must(uuid.NewV7()), EventExerciseID: link.ID, TaskID: uuid.Must(uuid.NewV7()), OrderIndex: order,
		Points: points, Published: true, Snapshot: []byte(`{"name":"` + name + `"}`), CreatedAt: itNow,
	})
	if err != nil {
		t.Fatalf("create challenge %s: %v", name, err)
	}
	return challenge
}

// The board of a team goes module by module in the organiser's order of modules, the tasks of a module in the order of
// its author, whatever the modules were attached first.
func TestTeamBoardGoesModuleByModule(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	q := db.Queries
	event := mustSeedEventForParticipants(t, db, "boardorder")
	first := boardSet(t, q, event.ID, "Board set one", itNow)
	second := boardSet(t, q, event.ID, "Board set two", itNow.Add(time.Minute))
	challenges := []postgres.EventChallenge{
		boardChallenge(t, q, first, 1, "a2", 100), boardChallenge(t, q, first, 0, "a1", 100),
		boardChallenge(t, q, second, 0, "b1", 100), boardChallenge(t, q, second, 1, "b2", 100),
	}
	if _, err := db.Pool.Exec(ctx, `UPDATE event_exercises SET sort_order = CASE WHEN id = $1 THEN 1 ELSE 0 END WHERE event_id = $2`, first.ID, event.ID); err != nil {
		t.Fatal(err)
	}
	captainID := mustSeedUser(t, db, "boardorder-captain@test.test")
	team, err := eventTeamModel.New(event.ID, captainID, "Order team", "board-order-code", itNow)
	if err != nil {
		t.Fatal(err)
	}
	if team, err = eventTeamRepo.New(q).Create(ctx, team); err != nil {
		t.Fatal(err)
	}
	for _, challenge := range challenges {
		if _, err = q.CreateTeamChallenge(ctx, postgres.CreateTeamChallengeParams{
			ID: uuid.Must(uuid.NewV7()), EventID: event.ID, EventTeamID: team.ID, EventChallengeID: challenge.ID,
			Snapshot: challenge.Snapshot, ExpectedFlag: "ICE{x}", Readiness: 2, CreatedAt: itNow,
		}); err != nil {
			t.Fatal(err)
		}
	}

	rows, err := q.ListTeamBoardChallenges(ctx, postgres.ListTeamBoardChallengesParams{EventTeamID: team.ID, PublishedOnly: true, At: time.Now()})
	if err != nil {
		t.Fatalf("list board: %v", err)
	}
	var got []string
	for _, row := range rows {
		got = append(got, row.ModuleName+":"+string(row.Snapshot))
	}
	want := []string{`Board set two:{"name": "b1"}`, `Board set two:{"name": "b2"}`, `Board set one:{"name": "a1"}`, `Board set one:{"name": "a2"}`}
	if !slices.Equal(got, want) {
		t.Fatalf("board = %q, want %q", got, want)
	}
}

// 0108: a set is all-or-nothing. Tasks removed one by one come back from
// the pinned version, and a set is shown when any of its tasks was shown.
func TestSetAllOrNothingMigration(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	q := db.Queries
	event := mustSeedEventForParticipants(t, db, "allornothing")
	removed := boardSet(t, q, event.ID, "Removed task set", itNow)
	mixed := boardSet(t, q, event.ID, "Mixed visibility set", itNow)
	boardChallenge(t, q, mixed, 0, "shown", 100)
	hidden := boardChallenge(t, q, mixed, 1, "hidden", 100)
	if _, err := db.Pool.Exec(ctx, `UPDATE event_challenges SET published = false WHERE id = $1`, hidden.ID); err != nil {
		t.Fatal(err)
	}
	var taskID uuid.UUID
	if err := db.Pool.QueryRow(ctx, `SELECT (v.variants->0->'tasks'->0->>'id')::uuid FROM exercise_versions v WHERE v.id = $1`, removed.ExerciseVersionID).Scan(&taskID); err != nil {
		t.Fatal(err)
	}
	up, err := os.ReadFile("migrations/0108_set_all_or_nothing.up.sql")
	if err != nil {
		t.Fatal(err)
	}
	if _, err = db.Pool.Exec(ctx, `ALTER TABLE event_exercises ADD COLUMN excluded_task_ids uuid[] NOT NULL DEFAULT '{}'`); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Pool.Exec(ctx, `UPDATE event_exercises SET excluded_task_ids = ARRAY[$2::uuid] WHERE id = $1`, removed.ID, taskID); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Pool.Exec(ctx, string(up)); err != nil {
		t.Fatalf("re-run 0108: %v", err)
	}
	restored, err := q.ListEventChallenges(ctx, removed.ID)
	if err != nil || len(restored) != 1 || restored[0].TaskID != taskID || restored[0].Points != 100 || restored[0].Published {
		t.Fatalf("restored task = %+v err=%v", restored, err)
	}
	if !strings.Contains(string(restored[0].Snapshot), `"name": "Find the flag"`) || !strings.Contains(string(restored[0].Snapshot), `"difficulty": "easy"`) {
		t.Fatalf("restored snapshot = %s", restored[0].Snapshot)
	}
	board, err := q.ListEventChallenges(ctx, mixed.ID)
	if err != nil || len(board) != 2 || !board[0].Published || !board[1].Published {
		t.Fatalf("a set with a shown task must be shown whole: %+v err=%v", board, err)
	}
}
