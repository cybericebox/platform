package postgres_test

import (
	"context"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/cybericebox/backend/internal/delivery/repository/eventTeamRepo"
	"github.com/cybericebox/backend/internal/delivery/repository/exerciseRepo"
	"github.com/cybericebox/backend/internal/delivery/repository/postgres"
	eventTeamModel "github.com/cybericebox/backend/internal/model/eventTeam"
	exerciseModel "github.com/cybericebox/backend/internal/model/exercise"
	"github.com/cybericebox/backend/internal/model/usertext"
	"github.com/cybericebox/backend/internal/testhelpers"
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

func boardNames(t *testing.T, q *postgres.Queries, teamID uuid.UUID) ([]string, []int32, []int32) {
	t.Helper()
	rows, err := q.ListTeamBoardChallenges(context.Background(), postgres.ListTeamBoardChallengesParams{EventTeamID: teamID, PublishedOnly: true, At: time.Now(), OtherGroupName: usertext.UngroupedChallenges})
	if err != nil {
		t.Fatalf("list board: %v", err)
	}
	names, positions, points := make([]string, 0, len(rows)), make([]int32, 0, len(rows)), make([]int32, 0, len(rows))
	for _, row := range rows {
		names = append(names, string(row.Snapshot))
		positions = append(positions, row.BoardPosition)
		points = append(points, row.Points)
	}
	return names, positions, points
}

// The group order set on the manage page crosses sets and is what the
// participant board reads; a move to another group goes to its end.
func TestChallengeBoardOrderInsideGroupAcrossSets(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	q := db.Queries
	event := mustSeedEventForParticipants(t, db, "boardorder")
	first := boardSet(t, q, event.ID, "Board set one", itNow)
	second := boardSet(t, q, event.ID, "Board set two", itNow.Add(time.Minute))
	a := boardChallenge(t, q, first, 0, "a", 100)
	b := boardChallenge(t, q, first, 1, "b", 100)
	c := boardChallenge(t, q, second, 0, "c", 100)
	group, err := q.CreateEventChallengeGroup(ctx, postgres.CreateEventChallengeGroupParams{ID: uuid.Must(uuid.NewV7()), EventID: event.ID, Name: "Web", OrderIndex: 0, CreatedAt: itNow})
	if err != nil {
		t.Fatal(err)
	}
	web := uuid.NullUUID{UUID: group.ID, Valid: true}
	for _, challenge := range []postgres.EventChallenge{a, b, c} {
		if _, err = q.SetEventChallengeGroup(ctx, postgres.SetEventChallengeGroupParams{GroupID: web, ID: challenge.ID, EventExerciseID: challenge.EventExerciseID}); err != nil {
			t.Fatal(err)
		}
	}

	captainID := mustSeedUser(t, db, "boardorder-captain@test.test")
	team, err := eventTeamModel.New(event.ID, captainID, "Order team", "board-order-code", itNow)
	if err != nil {
		t.Fatal(err)
	}
	if team, err = eventTeamRepo.New(q).Create(ctx, team); err != nil {
		t.Fatal(err)
	}
	for _, challenge := range []postgres.EventChallenge{c, b, a} {
		if _, err = q.CreateTeamChallenge(ctx, postgres.CreateTeamChallengeParams{
			ID: uuid.Must(uuid.NewV7()), EventID: event.ID, EventTeamID: team.ID, EventChallengeID: challenge.ID,
			Snapshot: challenge.Snapshot, ExpectedFlag: "ICE{x}", Readiness: 2, CreatedAt: itNow,
		}); err != nil {
			t.Fatal(err)
		}
	}

	ids, err := q.ListEventGroupChallengeIDs(ctx, postgres.ListEventGroupChallengeIDsParams{EventID: event.ID, GroupID: web})
	if err != nil || len(ids) != 3 {
		t.Fatalf("group challenges: %v err=%v", ids, err)
	}
	// Unordered: by set attach time, then set order.
	names, positions, _ := boardNames(t, q, team.ID)
	if want := []string{`{"name": "a"}`, `{"name": "b"}`, `{"name": "c"}`}; !equalStrings(names, want) || !equalInts(positions, []int32{0, 1, 2}) {
		t.Fatalf("default board order = %v %v", names, positions)
	}

	for index, challenge := range []postgres.EventChallenge{c, a, b} {
		affected, setErr := q.SetEventChallengeBoardOrder(ctx, postgres.SetEventChallengeBoardOrderParams{BoardOrder: pgtype.Int4{Int32: int32(index), Valid: true}, ID: challenge.ID, EventID: event.ID})
		if setErr != nil || affected != 1 {
			t.Fatalf("set board order: affected=%d err=%v", affected, setErr)
		}
	}
	// Another event cannot reorder this event's challenges.
	if affected, _ := q.SetEventChallengeBoardOrder(ctx, postgres.SetEventChallengeBoardOrderParams{BoardOrder: pgtype.Int4{Int32: 9, Valid: true}, ID: a.ID, EventID: uuid.Must(uuid.NewV7())}); affected != 0 {
		t.Fatal("board order must be scoped to the event")
	}
	names, _, _ = boardNames(t, q, team.ID)
	if want := []string{`{"name": "c"}`, `{"name": "a"}`, `{"name": "b"}`}; !equalStrings(names, want) {
		t.Fatalf("group board order = %v", names)
	}

	// Staying in the group keeps the position; leaving it clears it.
	if _, err = q.SetEventChallengeGroup(ctx, postgres.SetEventChallengeGroupParams{GroupID: web, ID: c.ID, EventExerciseID: c.EventExerciseID}); err != nil {
		t.Fatal(err)
	}
	var kept pgtype.Int4
	if err = db.Pool.QueryRow(ctx, `SELECT board_order FROM event_challenges WHERE id = $1`, c.ID).Scan(&kept); err != nil || !kept.Valid || kept.Int32 != 0 {
		t.Fatalf("same group must keep the position: %+v err=%v", kept, err)
	}
	if _, err = q.SetEventChallengeGroup(ctx, postgres.SetEventChallengeGroupParams{ID: c.ID, EventExerciseID: c.EventExerciseID}); err != nil {
		t.Fatal(err)
	}
	var cleared pgtype.Int4
	if err = db.Pool.QueryRow(ctx, `SELECT board_order FROM event_challenges WHERE id = $1`, c.ID).Scan(&cleared); err != nil || cleared.Valid {
		t.Fatalf("a move to another group must clear the position: %+v err=%v", cleared, err)
	}
	names, positions, _ = boardNames(t, q, team.ID)
	if want := []string{`{"name": "a"}`, `{"name": "b"}`, `{"name": "c"}`}; !equalStrings(names, want) || !equalInts(positions, []int32{0, 1, 0}) {
		t.Fatalf("board after the move = %v %v", names, positions)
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

func equalStrings(a, b []string) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i] != b[i] {
			return false
		}
	}
	return true
}

func equalInts(a, b []int32) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i] != b[i] {
			return false
		}
	}
	return true
}
