package event_test

import (
	"context"
	"fmt"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/assistantStatsRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventTeamRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/labActivityRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/retentionRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/userRepo"
	assistantModel "github.com/cybericebox/platform/backend/internal/model/assistant"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventTeamModel "github.com/cybericebox/platform/backend/internal/model/eventTeam"
	retentionModel "github.com/cybericebox/platform/backend/internal/model/retention"
	userModel "github.com/cybericebox/platform/backend/internal/model/user"
	"github.com/cybericebox/platform/backend/internal/useCase/assistant"
	"github.com/cybericebox/platform/backend/internal/useCase/labActivity"
	"github.com/cybericebox/platform/backend/internal/useCase/retention"
)

// statsActivity reports the same activity figures for every instance asked for.
type statsActivity struct{}

func (statsActivity) Activity(_ context.Context, keys []assistantStatsRepo.InstanceKey) (map[assistantStatsRepo.InstanceKey]assistantStatsRepo.Activity, error) {
	out := map[assistantStatsRepo.InstanceKey]assistantStatsRepo.Activity{}
	used, bytes, devices, minutes := true, 1234.0, 3.0, 7.5
	for _, k := range keys {
		out[k] = assistantStatsRepo.Activity{EgressUsed: &used, VPNBytes: &bytes, DevicesTouched: &devices, ConsoleMinutes: &minutes}
	}
	return out, nil
}

type statsPolicy struct{}

func (statsPolicy) RetentionPolicy(context.Context) (retentionModel.Policy, error) {
	return retentionModel.DefaultPolicy(), nil
}

// statsWorld is the stand fixture's event and a second one that uses the same two task versions, with what their teams
// did: attempts, solves, opened tasks, hints, lab transitions; and teams that never count (hidden, moderators).
type statsWorld struct {
	f      *standFixture
	keeper assistant.StatsKeeper
	second uuid.UUID
	asOf   time.Time
}

func (w *statsWorld) exec(t *testing.T, sql string, args ...any) {
	t.Helper()
	_, err := w.f.db.Pool.Exec(context.Background(), sql, args...)
	require.NoError(t, err, sql)
}

func newStatsWorld(t *testing.T, mode int) *statsWorld {
	t.Helper()
	ctx := context.Background()
	w := &statsWorld{f: newStandFixture(t), asOf: time.Now().Add(time.Hour).UTC()}
	f := w.f
	f.shiftLifecycle(t, -3*time.Hour, -time.Hour)
	w.keeper = assistant.StatsKeeper{
		Activity: statsActivity{},
		UoW:      postgres.NewUnitOfWorker[assistantStatsRepo.Queries](postgres.NewUoWFactory(f.db.Pool)),
	}
	f.uc.SetStatsKeeper(w.keeper)
	w.exec(t, `INSERT INTO assistant_stats_defaults (source, mode, updated_at) VALUES ('events', $1, now())`, mode)

	other, err := eventModel.NewEvent("second", "Second", time.Now().Add(-48*time.Hour), time.Time{}, f.ownerID, time.Now())
	require.NoError(t, err)
	created, err := eventRepo.New(f.db.Queries).Create(ctx, other)
	require.NoError(t, err)
	w.second = created.ID
	w.exec(t, `UPDATE events SET lifecycle_configured = true, publish_at = now() - interval '48 hours', start_at = now() - interval '3 hours',
		finish_at = now() - interval '1 hour', withdraw_at = now() + interval '1 day' WHERE id = $1`, w.second)

	// The first event's three teams of the fixture, two more in the second one.
	for i, team := range []uuid.UUID{f.blueID, f.redID, f.smallID} {
		w.play(t, f.eventID, team, f.staticChallenge, i, false)
		w.play(t, f.eventID, team, f.infraOne, i, true)
	}
	second := map[uuid.UUID]uuid.UUID{}
	for _, source := range []uuid.UUID{f.staticChallenge, f.infraOne} {
		second[source] = w.copyChallenge(t, source)
	}
	for i, team := range []uuid.UUID{w.newTeam(t, "Green", false), w.newTeam(t, "Gold", false), w.newTeam(t, "Staff", true)} {
		w.play(t, w.second, team, second[f.staticChallenge], i+3, false)
		w.play(t, w.second, team, second[f.infraOne], i+3, true)
	}
	return w
}

func (w *statsWorld) newTeam(t *testing.T, name string, moderators bool) uuid.UUID {
	t.Helper()
	ctx := context.Background()
	captain, err := userRepo.New(w.f.db.Queries).Create(ctx, userModel.NewIncompleteUser(uuid.Must(uuid.NewV7()), strings.ToLower(name)+"@stats.test", time.Now()))
	require.NoError(t, err)
	team, err := eventTeamModel.New(w.second, captain.ID, name, "stats-code-"+name, time.Now())
	require.NoError(t, err)
	team.AdmittedManually = true
	stored, err := eventTeamRepo.New(w.f.db.Queries).Create(ctx, team)
	require.NoError(t, err)
	if moderators {
		w.exec(t, `UPDATE event_teams SET moderators = true, hidden = true WHERE id = $1`, stored.ID)
	}
	return stored.ID
}

// copyChallenge attaches the challenge's task version to the second event.
func (w *statsWorld) copyChallenge(t *testing.T, source uuid.UUID) uuid.UUID {
	t.Helper()
	ctx := context.Background()
	var exercise, version, task uuid.UUID
	require.NoError(t, w.f.db.Pool.QueryRow(ctx, `SELECT ee.exercise_id, ee.exercise_version_id, ec.task_id FROM event_challenges ec
		JOIN event_exercises ee ON ee.id = ec.event_exercise_id WHERE ec.id = $1`, source).Scan(&exercise, &version, &task))
	attachment, err := w.f.db.Queries.CreateEventExercise(ctx, postgres.CreateEventExerciseParams{
		ID: uuid.Must(uuid.NewV7()), EventID: w.second, ExerciseID: exercise, ExerciseVersionID: version, Revision: 1, CreatedAt: time.Now(),
	})
	require.NoError(t, err)
	challenge, err := w.f.db.Queries.CreateEventChallenge(ctx, postgres.CreateEventChallengeParams{
		ID: uuid.Must(uuid.NewV7()), EventExerciseID: attachment.ID, TaskID: task, Points: 100, Published: true,
		Snapshot: []byte(`{}`), CreatedAt: time.Now(),
	})
	require.NoError(t, err)
	return challenge.ID
}

// play gives one team its work on one challenge; n varies the figures. A lab challenge is state-checked (no flag).
func (w *statsWorld) play(t *testing.T, eventID, teamID, challengeID uuid.UUID, n int, lab bool) {
	t.Helper()
	ctx := context.Background()
	flag := "ICE{x}"
	if lab {
		flag = ""
	}
	now := time.Now()
	row, err := w.f.db.Queries.CreateTeamChallenge(ctx, postgres.CreateTeamChallengeParams{
		ID: uuid.Must(uuid.NewV7()), EventID: eventID, EventTeamID: teamID, EventChallengeID: challengeID,
		Snapshot: []byte(`{}`), ExpectedFlag: flag, CreatedAt: now,
	})
	require.NoError(t, err)
	opened := now.Add(-time.Duration(100+n*10) * time.Minute)
	w.exec(t, `INSERT INTO event_activity (event_id, team_id, kind, subject_id, at) VALUES ($1, $2, 'task_opened', $3, $4)`, eventID, teamID, challengeID, opened)
	if !lab {
		for i := range n%3 + 1 {
			w.exec(t, `INSERT INTO challenge_attempts (id, event_id, event_team_id, team_challenge_id, user_id, answer, correct, received_at, created_at)
				VALUES ($1, $2, $3, $4, $5, $6, false, $7, $7)`, uuid.Must(uuid.NewV7()), eventID, teamID, row.ID, w.f.ownerID,
				fmt.Sprintf("ICE{wrong%d}", i), opened.Add(time.Duration(i+1)*time.Second))
		}
		w.exec(t, `INSERT INTO team_challenge_hint_unlocks (team_challenge_id, hint_id, event_id, event_team_id, event_challenge_id, unlocked_at, cost)
			VALUES ($1, $2, $3, $4, $5, $6, 0)`, row.ID, uuid.Must(uuid.NewV4()), eventID, teamID, challengeID, opened.Add(time.Minute))
	} else {
		for i, status := range []int{0, 1} {
			w.exec(t, `INSERT INTO event_stand_transitions (event_id, team_id, source, challenge_id, generation, to_status, at)
				VALUES ($1, $2, 'lab', $3, $4, $5, $6)`, eventID, teamID, challengeID, n%2, status, opened.Add(time.Duration(i*(30+n))*time.Second))
		}
	}
	if n%3 != 2 { // every third team does not solve
		require.NoError(t, w.f.db.Queries.UpsertTeamChallengeSolve(ctx, postgres.UpsertTeamChallengeSolveParams{
			TeamChallengeID: row.ID, SolvedAt: opened.Add(time.Duration(5+n*n) * time.Minute),
		}))
	}
}

func (w *statsWorld) source() assistant.EventsSource {
	return assistant.EventsSource{Store: assistantStatsRepo.New(w.f.db.Queries), Activity: statsActivity{}}
}

func (w *statsWorld) aggregates(t *testing.T) []assistantModel.Aggregate {
	t.Helper()
	got, err := w.source().Aggregates(context.Background(), nil, w.asOf)
	require.NoError(t, err)
	return got
}

func (w *statsWorld) deleteFirst(t *testing.T) {
	t.Helper()
	_, err := w.f.uc.ArchiveEvent(context.Background(), w.f.eventID, w.f.ownerID)
	require.NoError(t, err)
	require.NoError(t, w.f.uc.DeleteEvent(context.Background(), w.f.eventID, "Stands"))
}

func TestTaskStatisticsAreTheSameAfterAnEventIsDeleted(t *testing.T) {
	w := newStatsWorld(t, 3)
	f := w.f
	before := w.aggregates(t)
	require.Len(t, before, 2)
	for _, a := range before {
		require.EqualValues(t, 4, a.TeamsEngaged, "two teams of each event: hidden and moderator teams never count")
		require.NotNil(t, a.VPNBytesPerTeam)
	}
	refs := []assistantModel.TaskRef{before[0].TaskRef, before[1].TaskRef}

	// One event deleted: its kept facts and the other event's live rows merge into the same figures.
	w.deleteFirst(t)
	require.Equal(t, 4, f.count(t, `SELECT count(*) FROM assistant_task_facts`))
	require.Zero(t, f.count(t, `SELECT count(*) FROM assistant_stats_kept_events`), "the marker goes with its event")
	require.Equal(t, before, w.aggregates(t))

	// Keeping again changes nothing, and a kept event that still exists counts once.
	require.NoError(t, w.keeper.KeepEndedBefore(context.Background(), time.Now()))
	require.NoError(t, w.keeper.KeepEndedBefore(context.Background(), time.Now()))
	require.Equal(t, 8, f.count(t, `SELECT count(*) FROM assistant_task_facts`))
	require.Equal(t, before, w.aggregates(t))

	// Both gone: the figures stay, and so does the collection switch of their tasks.
	require.NoError(t, f.uc.DeleteEvent(context.Background(), w.second, "Second"))
	require.Equal(t, 8, f.count(t, `SELECT count(*) FROM assistant_task_facts`))
	require.Equal(t, before, w.aggregates(t))
	on, err := w.source().CollectionOn(context.Background(), refs)
	require.NoError(t, err)
	require.True(t, on[refs[0]] && on[refs[1]], "%v", on)
}

func TestTaskStatisticsAreTheSameAfterTheRetentionPurge(t *testing.T) {
	w := newStatsWorld(t, 3)
	f := w.f
	ctx := context.Background()
	before := w.aggregates(t)
	logs := func() int {
		return f.count(t, `SELECT (SELECT count(*) FROM event_activity WHERE kind = 'task_opened') + (SELECT count(*) FROM event_stand_transitions WHERE source = 'lab')`)
	}
	seeded := logs()

	// The purge alone takes nothing of an event whose facts are not kept.
	_, err := retentionRepo.New(f.db.Queries).PurgeEventAnalytics(ctx, time.Now().AddDate(1, 0, 0), 1000)
	require.NoError(t, err)
	require.Equal(t, seeded, logs())

	job := retention.New(retention.Dependencies{
		Store: retentionRepo.New(f.db.Queries), Stats: w.keeper, Policies: statsPolicy{},
		Now: func() time.Time { return time.Now().AddDate(5, 0, 0) },
	})
	require.NoError(t, job.EnforceDataRetention(ctx))
	require.Zero(t, logs(), "the logs are purged")
	require.Equal(t, 8, f.count(t, `SELECT count(*) FROM assistant_task_facts`))
	require.Equal(t, before, w.aggregates(t))

	require.NoError(t, job.EnforceDataRetention(ctx))
	require.Equal(t, 8, f.count(t, `SELECT count(*) FROM assistant_task_facts`))

	// Deleting a purged event does not keep it a second time.
	w.deleteFirst(t)
	require.Equal(t, 8, f.count(t, `SELECT count(*) FROM assistant_task_facts`))
	require.Equal(t, before, w.aggregates(t))
}

func TestKeptTaskStatisticsOfAnEventWithCollectionOffAreNotGiven(t *testing.T) {
	w := newStatsWorld(t, 1)
	require.NoError(t, w.keeper.KeepEndedBefore(context.Background(), time.Now()))
	require.Equal(t, 8, w.f.count(t, `SELECT count(*) FROM assistant_task_facts WHERE NOT collection_on`))
	require.Empty(t, w.aggregates(t))
	var exercise, version uuid.UUID
	require.NoError(t, w.f.db.Pool.QueryRow(context.Background(), `SELECT exercise_id, exercise_version_id FROM assistant_task_facts LIMIT 1`).Scan(&exercise, &version))
	ref := assistantModel.TaskRef{TaskRef: exercise.String(), Version: version.String()}
	on, err := w.source().CollectionOn(context.Background(), []assistantModel.TaskRef{ref})
	require.NoError(t, err)
	require.False(t, on[ref])
}

// A stop half way (a transaction that never commits) keeps nothing, so the next run keeps the event whole.
func TestTaskStatisticsKeptInAnUnfinishedTransactionAreNotKept(t *testing.T) {
	w := newStatsWorld(t, 3)
	// The laboratory's real activity reader: inside the transaction it must read through it, not beside it.
	w.keeper.Activity = labActivity.New(labActivity.Dependencies{Store: labActivityRepo.New(w.f.db.Queries)})
	txCtx, tx, unit, err := w.keeper.UoW.UnitOfWork(context.Background())
	require.NoError(t, err)
	require.NoError(t, w.keeper.KeepEvent(txCtx, tx, w.f.eventID))
	require.NoError(t, w.keeper.KeepEvent(txCtx, tx, w.f.eventID))
	require.NoError(t, unit.Restore())
	require.Zero(t, w.f.count(t, `SELECT count(*) FROM assistant_task_facts`))
	require.Zero(t, w.f.count(t, `SELECT count(*) FROM assistant_stats_kept_events`))
}

// The kept rows hold the task and figures, and nothing that says whose they are or when.
func TestKeptTaskStatisticsHaveNoIdentifyingColumn(t *testing.T) {
	w := newStatsWorld(t, 3)
	ctx := context.Background()
	require.NoError(t, w.keeper.KeepEndedBefore(ctx, time.Now()))
	rows, err := w.f.db.Pool.Query(ctx, `SELECT column_name FROM information_schema.columns WHERE table_name = 'assistant_task_facts'`)
	require.NoError(t, err)
	var columns []string
	for rows.Next() {
		var c string
		require.NoError(t, rows.Scan(&c))
		columns = append(columns, c)
	}
	require.NoError(t, rows.Err())
	slices.Sort(columns)
	require.Equal(t, []string{
		"attempts", "collection_on", "console_minutes", "devices_touched", "egress_used", "exercise_id", "exercise_version_id",
		"has_lab", "hints", "id", "image", "lab_broken", "lab_ready_seconds", "lab_restarts", "solve_seconds",
		"solved_subtasks", "state_checks", "subtasks", "vpn_bytes", "wrong_submissions",
	}, columns)
	require.Zero(t, w.f.count(t, `SELECT count(*) FROM assistant_task_facts f
		WHERE EXISTS (SELECT 1 FROM (SELECT id FROM events UNION SELECT id FROM event_teams UNION SELECT id FROM users
			UNION SELECT id FROM team_challenges) x WHERE position(x.id::text IN to_jsonb(f)::text) > 0)`))
}
