package postgres_test

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgerrcode"
	"github.com/jackc/pgx/v5/pgconn"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/challengeAttemptRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventLabRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventLabModel "github.com/cybericebox/platform/backend/internal/model/eventLab"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
)

// stT0 is the start of the seeded event (anSeed: 10:00-14:00).
var stT0 = anStart

func stH(h float64) time.Time { return stT0.Add(time.Duration(h * float64(time.Hour))) }

func stMustStage(t *testing.T, db *testhelpers.TestDB, event uuid.UUID, name string, open, close float64) uuid.UUID {
	t.Helper()
	id := uuid.Must(uuid.NewV7())
	rtExec(t, db, `INSERT INTO event_stages (id, event_id, name, opens_at, closes_at, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $4, $4)`,
		id, event, name, stH(open), stH(close))
	return id
}

func stPgCode(err error) string {
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) {
		return pgErr.Code
	}
	return ""
}

// The SQL phase function is the single definition every query uses; it must agree with the Go mirror at every
// boundary, for both start modes, pressed and not, and for a set without a stage.
func TestEventPartPhaseSQLMatchesGo(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	opens, closes := stH(2), stH(4)
	pressed := stH(0)
	for _, mode := range []eventModel.StartMode{eventModel.StartBySchedule, eventModel.StartByButton} {
		for _, started := range []*time.Time{nil, &pressed} {
			if mode == eventModel.StartBySchedule && started != nil {
				continue
			}
			for _, at := range []time.Time{opens.Add(-time.Microsecond), opens, stH(3), closes.Add(-time.Microsecond), closes, closes.Add(time.Microsecond), stH(40)} {
				var phase int16
				var arg any
				if started != nil {
					arg = *started
				}
				if err := db.Pool.QueryRow(ctx, `SELECT event_part_phase($1, $2, $3::smallint, $4, $5)`, opens, closes, int16(mode), arg, at).Scan(&phase); err != nil {
					t.Fatal(err)
				}
				if want := eventModel.PhaseOf(opens, &closes, mode, started, at); phase != int16(want) {
					t.Errorf("mode=%d pressed=%v at=%v: sql=%d go=%d", mode, started != nil, at, phase, want)
				}
			}
		}
	}
	for _, at := range []time.Time{opens.Add(-time.Microsecond), opens, stH(400)} {
		var phase int16
		if err := db.Pool.QueryRow(ctx, `SELECT event_part_phase($1, NULL, 0::smallint, NULL, $2)`, opens, at).Scan(&phase); err != nil {
			t.Fatal(err)
		}
		if want := eventModel.PhaseOf(opens, nil, eventModel.StartBySchedule, nil, at); phase != int16(want) {
			t.Errorf("a part with no end at=%v: sql=%d go=%d", at, phase, want)
		}
	}
	var phase int16
	if err := db.Pool.QueryRow(ctx, `SELECT event_part_phase(NULL, NULL, NULL, NULL, $1)`, stH(1)).Scan(&phase); err != nil || phase != int16(eventModel.StagePhaseOpen) {
		t.Fatalf("a set without a stage is open: phase=%d err=%v", phase, err)
	}
}

func TestEventStageConstraintsAndEpoch(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	f := anSeed(t, db, "stageschema")
	other := mustSeedEventForParticipants(t, db, "stageother")

	one := stMustStage(t, db, f.event, "One", 0, 1)
	stMustStage(t, db, f.event, "Two", 1, 2) // adjacent is allowed
	_, err := db.Pool.Exec(ctx, `INSERT INTO event_stages (id, event_id, name, opens_at, closes_at, created_at, updated_at) VALUES ($1, $2, 'Clash', $3, $4, $3, $3)`,
		uuid.Must(uuid.NewV7()), f.event, stH(1.5), stH(3))
	if stPgCode(err) != pgerrcode.ExclusionViolation {
		t.Fatalf("overlap must be refused by the exclusion constraint: %v", err)
	}
	_, err = db.Pool.Exec(ctx, `INSERT INTO event_stages (id, event_id, name, opens_at, closes_at, created_at, updated_at) VALUES ($1, $2, ' one ', $3, $4, $3, $3)`,
		uuid.Must(uuid.NewV7()), f.event, stH(5), stH(6))
	if stPgCode(err) != pgerrcode.UniqueViolation {
		t.Fatalf("the name is unique per event, case and space insensitive: %v", err)
	}
	_, err = db.Pool.Exec(ctx, `INSERT INTO event_stages (id, event_id, name, opens_at, closes_at, created_at, updated_at) VALUES ($1, $2, 'Backwards', $3, $3, $3, $3)`,
		uuid.Must(uuid.NewV7()), f.event, stH(5))
	if stPgCode(err) != pgerrcode.CheckViolation {
		t.Fatalf("opens_at < closes_at: %v", err)
	}
	// the same window is fine for another event
	stMustStage(t, db, other.ID, "One", 0, 1)

	// a set can only use a stage of its own event
	set := uuid.Nil
	if err = db.Pool.QueryRow(ctx, `SELECT event_exercise_id FROM event_challenges WHERE id = $1`, f.challenge).Scan(&set); err != nil {
		t.Fatal(err)
	}
	_, err = db.Pool.Exec(ctx, `UPDATE event_exercises SET stage_id = $2 WHERE id = $1`, set, one)
	if err != nil {
		t.Fatalf("own stage: %v", err)
	}
	var foreign uuid.UUID
	if err = db.Pool.QueryRow(ctx, `SELECT id FROM event_stages WHERE event_id = $1`, other.ID).Scan(&foreign); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Pool.Exec(ctx, `UPDATE event_exercises SET stage_id = $2 WHERE id = $1`, set, foreign); stPgCode(err) != pgerrcode.ForeignKeyViolation {
		t.Fatalf("a set must not use another event's stage: %v", err)
	}
	// a stage that still has sets cannot be deleted; with none it can
	if _, err = db.Queries.DeleteEventStage(ctx, postgres.DeleteEventStageParams{ID: one, EventID: f.event}); stPgCode(err) != pgerrcode.ForeignKeyViolation {
		t.Fatalf("a stage with sets must not be deleted: %v", err)
	}
	if n, err := db.Queries.CountEventStageSets(ctx, uuid.NullUUID{UUID: one, Valid: true}); err != nil || n != 1 {
		t.Fatalf("sets of the stage = %d err=%v", n, err)
	}

	// the epoch counts every started opens_at and closes_at
	epoch := func(at time.Time) int32 {
		var n int32
		if err := db.Pool.QueryRow(ctx, `SELECT event_stage_epoch($1, $2)`, f.event, at).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	for at, want := range map[time.Time]int32{stH(-1): 0, stH(0): 1, stH(1): 3, stH(1.5): 3, stH(2): 4, stH(9): 4} {
		// One opens at 0 and closes at 1; Two opens at 1 and closes at 2
		if got := epoch(at); got != want {
			t.Errorf("epoch(%v) = %d, want %d", at, got, want)
		}
	}
	if n := func() int32 {
		var n int32
		if err := db.Pool.QueryRow(ctx, `SELECT event_stage_epoch($1, $2)`, uuid.Must(uuid.NewV7()), stH(3)).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}(); n != 0 {
		t.Fatalf("an event without stages has epoch 0, got %d", n)
	}

	// deleting the event cascades to its stages and sets in one statement
	if _, err = db.Pool.Exec(ctx, `DELETE FROM events WHERE id = $1`, f.event); err != nil {
		t.Fatalf("event deletion must cascade through stages and sets: %v", err)
	}
}

func stRowByChallenge(t *testing.T, rows []postgres.ListTeamBoardChallengesRow, id uuid.UUID) (postgres.ListTeamBoardChallengesRow, bool) {
	t.Helper()
	for _, row := range rows {
		if row.EventChallengeID == id {
			return row, true
		}
	}
	return postgres.ListTeamBoardChallengesRow{}, false
}

func stSetOf(t *testing.T, db *testhelpers.TestDB, challenge uuid.UUID) uuid.UUID {
	t.Helper()
	var set uuid.UUID
	if err := db.Pool.QueryRow(context.Background(), `SELECT event_exercise_id FROM event_challenges WHERE id = $1`, challenge).Scan(&set); err != nil {
		t.Fatal(err)
	}
	return set
}

// Board read, access read and hint state follow the stage phase at the given moment; the moderators board keeps
// everything; a set without a stage is unaffected.
func TestStagePhaseGatesBoardAccessAndHints(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	f := anSeed(t, db, "stagegates")
	rtExec(t, db, `UPDATE event_challenges SET published = true`)
	set := stSetOf(t, db, f.challenge)
	stage := stMustStage(t, db, f.event, "Gate", 1, 2)
	rtExec(t, db, `UPDATE event_exercises SET stage_id = $2 WHERE id = $1`, set, stage)

	cases := []struct {
		name    string
		at      time.Time
		visible bool
		phase   int16
		closed  bool
	}{
		{"upcoming", stH(0.5), false, 0, false},
		{"open", stH(1.5), true, 1, false},
		{"closed", stH(3), true, 3, true},
	}
	for _, c := range cases {
		board, err := db.Queries.ListTeamBoardChallenges(ctx, postgres.ListTeamBoardChallengesParams{EventTeamID: f.team, PublishedOnly: true, At: c.at})
		if err != nil {
			t.Fatal(err)
		}
		row, found := stRowByChallenge(t, board, f.challenge)
		if found != c.visible {
			t.Fatalf("%s: participant board visible=%v, want %v", c.name, found, c.visible)
		}
		if found && (row.StagePhase != c.phase || !row.StageID.Valid || row.StageID.UUID != stage) {
			t.Fatalf("%s: row phase=%d stage=%v", c.name, row.StagePhase, row.StageID)
		}
		moderators, err := db.Queries.ListTeamBoardChallenges(ctx, postgres.ListTeamBoardChallengesParams{EventTeamID: f.moderators, PublishedOnly: false, At: c.at})
		if err != nil {
			t.Fatal(err)
		}
		if _, ok := stRowByChallenge(t, moderators, f.challenge); !ok {
			t.Fatalf("%s: the moderators board keeps everything", c.name)
		}
		access, err := db.Queries.GetEventChallengeAccess(ctx, postgres.GetEventChallengeAccessParams{ID: f.challenge, At: c.at})
		if err != nil || !access.Published || access.Phase != c.phase {
			t.Fatalf("%s: access=%+v err=%v", c.name, access, err)
		}
		hints, err := db.Queries.GetTeamChallengeHints(ctx, postgres.GetTeamChallengeHintsParams{EventTeamID: f.team, EventChallengeID: f.challenge, At: c.at})
		if err != nil || hints.StagePhase != c.phase {
			t.Fatalf("%s: hints phase=%d err=%v", c.name, hints.StagePhase, err)
		}
	}

	// no stage: always open
	rtExec(t, db, `UPDATE event_exercises SET stage_id = NULL WHERE id = $1`, set)
	if access, err := db.Queries.GetEventChallengeAccess(ctx, postgres.GetEventChallengeAccessParams{ID: f.challenge, At: stH(0.1)}); err != nil || access.Phase != 1 {
		t.Fatalf("no stage: %+v err=%v", access, err)
	}
}

// Categories are derived from the tasks the board returns, so a module with only hidden tasks never appears.
func TestEmptyCategoriesAbsentFromBoard(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	f := anSeed(t, db, "stagegroups")
	rtExec(t, db, `UPDATE event_challenges SET published = true`)
	stage := stMustStage(t, db, f.event, "Later", 2, 3)
	rtExec(t, db, `UPDATE event_exercises SET stage_id = $2 WHERE id = $1`, stSetOf(t, db, f.challenge), stage)
	board, err := db.Queries.ListTeamBoardChallenges(ctx, postgres.ListTeamBoardChallengesParams{EventTeamID: f.team, PublishedOnly: true, At: stH(1)})
	if err != nil || len(board) != 0 {
		t.Fatalf("an upcoming stage's task must not reach the board, so its module is absent: %d rows err=%v", len(board), err)
	}
	board, err = db.Queries.ListTeamBoardChallenges(ctx, postgres.ListTeamBoardChallengesParams{EventTeamID: f.team, PublishedOnly: true, At: stH(2.5)})
	if err != nil || len(board) != 1 || board[0].ModuleName == "" {
		t.Fatalf("once the stage opens the module shows with its task: %+v err=%v", board, err)
	}
}

// Lab access: the allowed list follows the phase (upcoming and closed are out, the
// moderators team is never gated), and the sync wakes at a stage boundary through the epoch alone.
func TestLabAccessFollowsStagesAndWakesAtBoundaries(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	f := ltSeed(t, db, "stagelab")
	rtExec(t, db, `UPDATE event_challenges SET published = true`)
	rtExec(t, db, `INSERT INTO lab_bindings (id, event_id, event_team_id, event_challenge_id, lab_group_name, lab_name, readiness, created_at, deployed_at)
VALUES ($1, $2, $3, $4, $5, $6, 1, $7, $7)`, uuid.Must(uuid.NewV7()), f.event, f.team, f.challenge, f.group, f.lab, anStart)
	rtExec(t, db, `INSERT INTO lab_bindings (id, event_id, event_team_id, event_challenge_id, lab_group_name, lab_name, readiness, created_at, deployed_at)
VALUES ($1, $2, $3, $4, $5, $6, 1, $7, $7)`, uuid.Must(uuid.NewV7()), f.event, f.moderators, f.challenge, "mod-"+f.group, f.lab, anStart)
	set := stSetOf(t, db, f.challenge)
	available := func(team uuid.UUID) bool {
		t.Helper()
		labs, err := db.Queries.ListEventLabAccessLabs(ctx, team)
		if err != nil || len(labs) != 1 {
			t.Fatalf("labs=%v err=%v", labs, err)
		}
		return labs[0].Available
	}
	now := time.Now()
	// a published event that closes well after every window below
	rtExec(t, db, `UPDATE events SET lifecycle_configured = true, publish_at = $2, start_at = $3, finish_at = $4, withdraw_at = $5 WHERE id = $1`,
		f.event, now.Add(-48*time.Hour), now.Add(-24*time.Hour), now.Add(48*time.Hour), now.Add(72*time.Hour))
	// the policy uses now(): put the stage windows around the real now
	window := func(open, close time.Duration) {
		rtExec(t, db, `UPDATE event_exercises SET stage_id = NULL WHERE id = $1`, set)
		rtExec(t, db, `DELETE FROM event_stages WHERE event_id = $1 AND true`, f.event)
		id := uuid.Must(uuid.NewV7())
		rtExec(t, db, `INSERT INTO event_stages (id, event_id, name, opens_at, closes_at, created_at, updated_at) VALUES ($1, $2, 'Lab', $3, $4, $3, $3)`,
			id, f.event, now.Add(open), now.Add(close))
		rtExec(t, db, `UPDATE event_exercises SET stage_id = $2 WHERE id = $1`, set, id)
	}
	window(time.Hour, 2*time.Hour)
	if available(f.team) {
		t.Fatal("an upcoming stage's lab must be closed")
	}
	if available(f.moderators) {
		t.Fatal("the hidden team of the organisers is gated by a stage like every team")
	}
	window(-time.Hour, time.Hour)
	if !available(f.team) {
		t.Fatal("an open stage's lab is open")
	}
	window(-2*time.Hour, -time.Hour)
	if available(f.team) {
		t.Fatal("a closed stage's lab access goes to zero")
	}

	// the sync: once applied it is clean; a stage boundary alone makes it dirty
	apply := func() {
		t.Helper()
		dirty, err := db.Queries.ListDirtyEventLabAccessSyncs(ctx, 100)
		if err != nil {
			t.Fatal(err)
		}
		for _, row := range dirty {
			operation := uuid.Must(uuid.NewV7())
			target, materializeErr := db.Queries.MaterializeEventLabAccessPolicy(ctx, postgres.MaterializeEventLabAccessPolicyParams{EventTeamID: row.EventTeamID, ExpectedRevision: row.DesiredRevision, OperationID: uuid.NullUUID{UUID: operation, Valid: true}, PolicyFingerprint: fmt.Sprintf("%t/%t/%d", row.RuntimeOpen, row.VpnEnabled, row.StageEpoch), ExpectedGroupUid: "group-uid", UpdatedAt: now})
			if materializeErr != nil {
				t.Fatal(materializeErr)
			}
			seedACLMonitoringCertificate(t, db, f.event, row.EventTeamID, "group", operation, target.DesiredRevision, now)
			if _, err = db.Queries.MarkEventLabAccessSyncApplied(ctx, postgres.MarkEventLabAccessSyncAppliedParams{LabGroupName: "group", EventTeamID: row.EventTeamID, DesiredRevision: target.DesiredRevision, OperationID: operation, PolicyFingerprint: target.PolicyFingerprint, ExpectedGroupUid: "group-uid", AccessFenceVpnBootID: "boot",
				RuntimeOpen: row.RuntimeOpen, VpnEnabled: row.VpnEnabled, StageEpoch: row.StageEpoch, UpdatedAt: now}); err != nil {
				t.Fatal(err)
			}
		}
	}
	rtExec(t, db, `UPDATE events SET lifecycle_configured = true, publish_at = $2, start_at = $3, finish_at = $4, withdraw_at = $5 WHERE id = $1`,
		f.event, now.Add(-48*time.Hour), now.Add(-24*time.Hour), now.Add(48*time.Hour), now.Add(72*time.Hour))
	rtExec(t, db, `UPDATE event_exercises SET stage_id = NULL WHERE id = $1`, set)
	rtExec(t, db, `DELETE FROM event_stages WHERE event_id = $1 AND true`, f.event)
	if _, err := db.Queries.RequestEventLabAccessSync(ctx, postgres.RequestEventLabAccessSyncParams{EventTeamID: f.team, UpdatedAt: now}); err != nil {
		t.Fatal(err)
	}
	apply()
	dirty := func() int {
		rows, err := db.Queries.ListDirtyEventLabAccessSyncs(ctx, 100)
		if err != nil {
			t.Fatal(err)
		}
		return len(rows)
	}
	if dirty() != 0 {
		t.Fatal("an applied sync with no stages is clean")
	}
	// a stage that has already opened changes the epoch: the sync is dirty with no revision or runtime change
	stMustStageAt(t, db, f.event, "Boundary", now.Add(-time.Minute), now.Add(time.Hour))
	rows, err := db.Queries.ListDirtyEventLabAccessSyncs(ctx, 100)
	if err != nil || len(rows) != 1 || rows[0].StageEpoch != 1 || rows[0].DesiredRevision != rows[0].AppliedRevision {
		t.Fatalf("the sync must wake on the epoch alone: %+v err=%v", rows, err)
	}
	apply()
	if dirty() != 0 {
		t.Fatal("applying the epoch cleans the sync")
	}
	// the close of a started stage is an epoch boundary too: it wakes the sync
	rtExec(t, db, `UPDATE event_exercises SET stage_id = NULL WHERE id = $1`, set)
	rtExec(t, db, `DELETE FROM event_stages WHERE event_id = $1 AND true`, f.event)
	stMustStageAt(t, db, f.event, "Closing", now.Add(-2*time.Hour), now.Add(time.Hour))
	apply()
	rtExec(t, db, `UPDATE event_stages SET closes_at = $2 WHERE event_id = $1`, f.event, now.Add(-30*time.Minute))
	if dirty() != 1 {
		t.Fatal("the close of a started stage must wake the sync")
	}
}

func stMustStageAt(t *testing.T, db *testhelpers.TestDB, event uuid.UUID, name string, opens, closes time.Time) uuid.UUID {
	t.Helper()
	id := uuid.Must(uuid.NewV7())
	rtExec(t, db, `INSERT INTO event_stages (id, event_id, name, opens_at, closes_at, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $4, $4)`,
		id, event, name, opens, closes)
	return id
}

// The decay window of a staged set is its stage; an unstaged set keeps the event window.
func TestScoringContextUsesTheStageWindow(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	f := anSeed(t, db, "stagescoring")
	set := stSetOf(t, db, f.challenge)
	row, err := db.Queries.GetTeamChallengeScoringContext(ctx, f.teamChallenge)
	if err != nil || row.StageOpensAt.Valid || row.StageClosesAt.Valid {
		t.Fatalf("unstaged: %+v err=%v", row, err)
	}
	if !row.StartAt.Equal(stT0) {
		t.Fatalf("the event window start = %v", row.StartAt)
	}
	// the event spans its parts, from the first to the last
	stMustStage(t, db, f.event, "Early", 0, 0.5)
	stMustStage(t, db, f.event, "Late", 3, 4)
	stage := stMustStage(t, db, f.event, "Window", 1, 2)
	rtExec(t, db, `UPDATE event_exercises SET stage_id = $2 WHERE id = $1`, set, stage)
	row, err = db.Queries.GetTeamChallengeScoringContext(ctx, f.teamChallenge)
	if err != nil || !row.StageOpensAt.Valid || !row.StageOpensAt.Time.Equal(stH(1)) || !row.StageClosesAt.Valid || !row.StageClosesAt.Time.Equal(stH(2)) {
		t.Fatalf("staged: %+v err=%v", row, err)
	}
	// the repository hands the decay its window: the stage for a staged set, the event for an unstaged one
	scoring, err := challengeAttemptRepo.New(db.Queries).GetScoringContext(ctx, f.teamChallenge)
	if err != nil || !scoring.StartAt.Equal(stH(1)) || scoring.FinishAt == nil || !scoring.FinishAt.Equal(stH(2)) {
		t.Fatalf("staged window: %+v err=%v", scoring, err)
	}
	rtExec(t, db, `UPDATE event_exercises SET stage_id = NULL WHERE id = $1`, set)
	scoring, err = challengeAttemptRepo.New(db.Queries).GetScoringContext(ctx, f.teamChallenge)
	if err != nil || !scoring.StartAt.Equal(stT0) || scoring.FinishAt == nil || !scoring.FinishAt.Equal(stH(4)) {
		t.Fatalf("an unstaged set keeps the event window: %+v err=%v", scoring, err)
	}
}

// The stand engine holds back the labs of a later stage: they are not deployed and not counted by the
// event-start barrier until their sets are due.
func TestStandCountersAndPendingSkipNotDueSets(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	f := ltSeed(t, db, "stagestands")
	rtExec(t, db, `INSERT INTO lab_bindings (id, event_id, event_team_id, event_challenge_id, lab_group_name, lab_name, readiness, created_at)
VALUES ($1, $2, $3, $4, $5, $6, 0, $7)`, uuid.Must(uuid.NewV7()), f.event, f.team, f.challenge, f.group, f.lab, anStart)
	set := stSetOf(t, db, f.challenge)
	// A deployable fixture needs the canonical identity and complete pin introduced in 0160.
	lab, err := eventLabModel.New(eventLabModel.NewInput{EventID: f.event, TeamID: f.team, EventExerciseID: set, Ref: eventLabModel.Ref{Group: f.group, Lab: f.lab}, ObjectiveIDs: []uuid.UUID{f.challenge}, Policy: eventLabModel.DefaultPolicy()}, anStart)
	if err != nil {
		t.Fatal(err)
	}
	lab.MarkMaterialized(anStart)
	labs := eventLabRepo.New(db.Queries)
	if err = labs.Create(ctx, lab, []uuid.UUID{f.challenge}); err != nil {
		t.Fatal(err)
	}
	if n, err := labs.AttachBindings(ctx, lab.ID); err != nil || n != 1 {
		t.Fatal(n, err)
	}
	pending := func(notDue ...uuid.UUID) int {
		rows, err := db.Queries.ListPendingEventLabBindings(ctx, postgres.ListPendingEventLabBindingsParams{EventID: f.event, NotDueExerciseIds: append([]uuid.UUID{}, notDue...)})
		if err != nil {
			t.Fatal(err)
		}
		return len(rows)
	}
	counter := func(notDue ...uuid.UUID) int64 {
		rows, err := db.Queries.ListStandTeams(ctx, postgres.ListStandTeamsParams{EventID: f.event, NotDueExerciseIds: append([]uuid.UUID{}, notDue...)})
		if err != nil {
			t.Fatal(err)
		}
		for _, row := range rows {
			if row.ID == f.team {
				return row.PendingLabs
			}
		}
		t.Fatal("team not listed")
		return 0
	}
	if pending() != 1 || counter() != 1 {
		t.Fatalf("a due pending lab is deployed and counted: pending=%d counter=%d", pending(), counter())
	}
	if pending(set) != 0 || counter(set) != 0 {
		t.Fatalf("a not due set's lab is neither deployed nor counted: pending=%d counter=%d", pending(set), counter(set))
	}
	if pending(uuid.Must(uuid.NewV7())) != 1 {
		t.Fatal("an unrelated not-due set changes nothing")
	}
}

// An event's schedule becomes its first part; an archived event takes the dates the archive kept; down and up again
// lose nothing.
func TestEventTimeAsPartsMigration(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	f := anSeed(t, db, "partsmigration")
	run := func(name string) {
		t.Helper()
		sql, err := os.ReadFile(filepath.Join("migrations", name))
		if err != nil {
			t.Fatal(err)
		}
		if _, err = db.Pool.Exec(ctx, string(sql)); err != nil {
			t.Fatalf("%s: %v", name, err)
		}
	}
	window := func() (start time.Time, finish *time.Time) {
		t.Helper()
		if err := db.Pool.QueryRow(ctx, `SELECT start_at, finish_at FROM events WHERE id = $1`, f.event).Scan(&start, &finish); err != nil {
			t.Fatal(err)
		}
		return start, finish
	}
	start, finish := window()
	run("0329_event_parts_time.down.sql")
	run("0329_event_parts_time.up.sql")
	var name string
	var opens time.Time
	var closes *time.Time
	if err := db.Pool.QueryRow(ctx, `SELECT name, opens_at, closes_at FROM event_stages WHERE event_id = $1`, f.event).Scan(&name, &opens, &closes); err != nil {
		t.Fatal(err)
	}
	if name != "" || !opens.Equal(start) || finish == nil || closes == nil || !closes.Equal(*finish) {
		t.Fatalf("first part = %q %v..%v, event %v..%v", name, opens, closes, start, finish)
	}
	if n := rtCount(t, db, `SELECT count(*) FROM event_exercises WHERE event_id = $1 AND stage_id IS NOT NULL`, f.event); n != 0 {
		t.Fatal("sets of tasks stay without a part")
	}
	run("0329_event_parts_time.down.sql")
	if n := rtCount(t, db, `SELECT count(*) FROM event_stages WHERE event_id = $1`, f.event); n != 0 {
		t.Fatal("the down migration removes the part it stood for")
	}

	// archived before the migration: the event's dates are collapsed, the snapshot holds the schedule
	rtExec(t, db, `INSERT INTO event_archive_snapshots (event_id, archived_at, archive_at, lifecycle_configured, join_policy, publish_at, start_at, finish_at)
SELECT id, now(), NULL, true, join_policy, publish_at, start_at, finish_at FROM events WHERE id = $1`, f.event)
	rtExec(t, db, `UPDATE events SET archive_at = now(), finish_at = now(), withdraw_at = now() + interval '1 microsecond' WHERE id = $1`, f.event)
	run("0329_event_parts_time.up.sql")
	if err := db.Pool.QueryRow(ctx, `SELECT opens_at, closes_at FROM event_stages WHERE event_id = $1`, f.event).Scan(&opens, &closes); err != nil {
		t.Fatal(err)
	}
	if !opens.Equal(start) || closes == nil || !closes.Equal(*finish) {
		t.Fatalf("an archived event keeps its schedule in the part: %v..%v", opens, closes)
	}
	if _, archivedFinish := window(); archivedFinish == nil || archivedFinish.Equal(*finish) {
		t.Fatalf("the archived event stays cut at the archive: %v", archivedFinish)
	}
}

// 0273 rolls back and applies again cleanly (the columns, the table and the functions).
func TestEventPartsMigrationDownThenUp(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	run := func(name string) {
		t.Helper()
		sql, err := os.ReadFile(filepath.Join("migrations", name))
		if err != nil {
			t.Fatal(err)
		}
		if _, err = db.Pool.Exec(ctx, string(sql)); err != nil {
			t.Fatalf("%s: %v", name, err)
		}
	}
	column := func(table, name string) int {
		return rtCount(t, db, `SELECT count(*) FROM information_schema.columns WHERE table_name = $1 AND column_name = $2`, table, name)
	}
	// Later migrations that rebuild the view of the answers go first, and come back at the end.
	run("0329_event_parts_time.down.sql")
	run("0298_drop_reviewed_answers.down.sql")
	run("0286_judged_wrong_answers.down.sql")
	run("0273_event_parts.down.sql")
	if column("events", "start_mode") != 0 || column("event_stages", "kind") != 0 || column("event_stages", "returnable") != 1 {
		t.Fatal("the down migration must restore the old shape")
	}
	if n := rtCount(t, db, `SELECT count(*) FROM information_schema.tables WHERE table_name = 'event_stage_teams'`); n != 0 {
		t.Fatal("event_stage_teams after down")
	}
	run("0273_event_parts.up.sql")
	if column("events", "start_mode") != 1 || column("event_stages", "kind") != 1 || column("event_stages", "returnable") != 0 {
		t.Fatal("the up migration must apply again")
	}
	if column("challenge_attempts", "practice") != 0 {
		t.Fatal("practice is gone")
	}
	run("0286_judged_wrong_answers.up.sql")
	run("0298_drop_reviewed_answers.up.sql")
	run("0329_event_parts_time.up.sql")
}

// Between parts and after the end the VPN stays connected: a boundary of a part only changes the reach (the stage epoch of
// the policy); the sync keeps its revision, so no profile or group is recreated, and vpn_enabled does not move.
func TestVPNStaysConnectedAcrossPartBoundariesAndTheEnd(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	f := ltSeed(t, db, "stagevpn")
	rtExec(t, db, `UPDATE event_challenges SET published = true`)
	now := time.Now()
	rtExec(t, db, `UPDATE events SET lifecycle_configured = true, publish_at = $2, start_at = $3, finish_at = $4, withdraw_at = $5 WHERE id = $1`,
		f.event, now.Add(-48*time.Hour), now.Add(-24*time.Hour), now.Add(48*time.Hour), now.Add(72*time.Hour))
	rtExec(t, db, `UPDATE events SET infrastructure_allowed = true, available_from = publish_at - interval '1 hour', archive_at = NULL WHERE id = $1`, f.event)
	if _, err := db.Queries.RequestEventLabAccessSync(ctx, postgres.RequestEventLabAccessSyncParams{EventTeamID: f.team, UpdatedAt: now}); err != nil {
		t.Fatal(err)
	}
	apply := func() {
		t.Helper()
		dirty, err := db.Queries.ListDirtyEventLabAccessSyncs(ctx, 100)
		if err != nil {
			t.Fatal(err)
		}
		for _, row := range dirty {
			operation := uuid.Must(uuid.NewV7())
			target, materializeErr := db.Queries.MaterializeEventLabAccessPolicy(ctx, postgres.MaterializeEventLabAccessPolicyParams{EventTeamID: row.EventTeamID, ExpectedRevision: row.DesiredRevision, OperationID: uuid.NullUUID{UUID: operation, Valid: true}, PolicyFingerprint: fmt.Sprintf("%t/%t/%d", row.RuntimeOpen, row.VpnEnabled, row.StageEpoch), ExpectedGroupUid: "group-uid", UpdatedAt: now})
			if materializeErr != nil {
				t.Fatal(materializeErr)
			}
			seedACLMonitoringCertificate(t, db, f.event, row.EventTeamID, "group", operation, target.DesiredRevision, now)
			if _, err = db.Queries.MarkEventLabAccessSyncApplied(ctx, postgres.MarkEventLabAccessSyncAppliedParams{LabGroupName: "group", EventTeamID: row.EventTeamID, DesiredRevision: target.DesiredRevision, OperationID: operation, PolicyFingerprint: target.PolicyFingerprint, ExpectedGroupUid: "group-uid", AccessFenceVpnBootID: "boot",
				RuntimeOpen: row.RuntimeOpen, VpnEnabled: row.VpnEnabled, StageEpoch: row.StageEpoch, UpdatedAt: now}); err != nil {
				t.Fatal(err)
			}
		}
	}
	apply()
	dirty := func() []postgres.ListDirtyEventLabAccessSyncsRow {
		rows, err := db.Queries.ListDirtyEventLabAccessSyncs(ctx, 100)
		if err != nil {
			t.Fatal(err)
		}
		return rows
	}
	if len(dirty()) != 0 {
		t.Fatal("an applied sync is clean")
	}
	// part one opens (a boundary), then closes (a boundary) and a break follows: every boundary wakes the sync, none
	// disconnects the VPN or asks for a new revision
	stage := stMustStageAt(t, db, f.event, "One", now.Add(-time.Hour), now.Add(time.Hour))
	later := stMustStageAt(t, db, f.event, "Two", now.Add(2*time.Hour), now.Add(3*time.Hour))
	for _, step := range []string{"part open", "part closed, break"} {
		rows := dirty()
		if len(rows) != 1 || !rows[0].VpnEnabled || rows[0].DesiredRevision != rows[0].AppliedRevision {
			t.Fatalf("%s: the VPN stays on and the revision stays: %+v", step, rows)
		}
		apply()
		if step == "part open" {
			rtExec(t, db, `UPDATE event_stages SET closes_at = $2 WHERE id = $1`, stage, now.Add(-time.Minute))
		}
	}
	// the event ends: the runtime closes, the VPN is still connected (teardown is the only thing that ends it)
	rtExec(t, db, `UPDATE event_stages SET opens_at = $2, closes_at = $3 WHERE id = $1`, later, now.Add(-50*time.Second), now.Add(-30*time.Second))
	var applied bool
	_ = db.Pool.QueryRow(ctx, `SELECT runtime_open FROM event_lab_access_syncs WHERE event_team_id = $1`, f.team).Scan(&applied)
	rows := dirty()
	if len(rows) != 1 || rows[0].RuntimeOpen || !rows[0].VpnEnabled || rows[0].DesiredRevision != rows[0].AppliedRevision {
		t.Fatalf("after the end the reach closes and the VPN stays on, no new revision: %+v (applied runtime_open=%v)", rows, applied)
	}
}
