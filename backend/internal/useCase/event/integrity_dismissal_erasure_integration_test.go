package event_test

import (
	"context"
	"os"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventAnalyticsRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/retentionRepo"
	eventAnalyticsModel "github.com/cybericebox/platform/backend/internal/model/eventAnalytics"
	retentionModel "github.com/cybericebox/platform/backend/internal/model/retention"
)

// "Do not flag such cases" keeps working when its note is erased and its value is only a hash, and the migration turns
// the values stored before into the hashes the code compares.
func TestIntegrityDismissalsKeepWorkingAfterTheirTextsGo(t *testing.T) {
	f := newFairPlayFixture(t)
	ctx := context.Background()
	now := time.Now().UTC()
	f.exec(t, `UPDATE events SET lifecycle_configured = true, manual_finished_at = NULL, publish_at = $2::timestamptz - interval '3 days',
		start_at = $2::timestamptz - interval '2 days', finish_at = $2::timestamptz + interval '1 hour', withdraw_at = NULL, archive_at = NULL WHERE id = $1`, f.eventID, now)
	var exercise uuid.UUID
	require.NoError(t, f.db.Pool.QueryRow(ctx, "SELECT exercise_id FROM event_exercises WHERE event_id = $1 LIMIT 1", f.eventID).Scan(&exercise))
	task := uuid.Must(uuid.NewV7())
	insert := func(scope string, event *uuid.UUID, value string) {
		f.exec(t, `INSERT INTO integrity_dismissals (id, scope, event_id, exercise_id, task_id, kind, key, note, created_at)
			VALUES ($1, $2, $3, $4, $5, 'shared_wrong', $6, 'SECRET note', $7)`, uuid.Must(uuid.NewV7()), scope, event, exercise, task, value, now)
	}
	// Rows as they were written before the key became a hash.
	insert("event", &f.eventID, "ice{decoy-event}")
	insert("exercise", nil, "ice{decoy-catalog}")
	migration, err := os.ReadFile("../../delivery/repository/postgres/migrations/0297_integrity_dismissal_keys.up.sql")
	require.NoError(t, err)
	f.exec(t, string(migration))

	suppressed := func() {
		t.Helper()
		stored, err := eventAnalyticsRepo.New(f.db.Queries).Dismissals(ctx, f.eventID)
		require.NoError(t, err)
		require.Len(t, stored, 2)
		var dismissals []eventAnalyticsModel.Dismissal
		for _, d := range stored {
			dismissals = append(dismissals, eventAnalyticsModel.Dismissal{ExerciseID: d.ExerciseID, TaskID: d.TaskID, Kind: d.Kind, Key: d.Key})
		}
		flagged := []eventAnalyticsModel.FlaggedSolve{{ExerciseID: exercise, TaskID: task, Signals: []eventAnalyticsModel.IntegritySignal{{
			Kind: eventAnalyticsModel.IntegritySharedWrong, Answers: []eventAnalyticsModel.SharedAnswer{{Value: "ice{decoy-event}"}, {Value: "ice{decoy-catalog}"}},
		}}}}
		require.Empty(t, eventAnalyticsModel.ApplyDismissals(flagged, dismissals))
	}
	noted := func() int { return f.count(t, "SELECT count(*) FROM integrity_dismissals WHERE note <> ''") }
	erase := func(days int) {
		_, err := retentionRepo.New(f.db.Queries).EraseDismissalNotes(ctx, retentionModel.DefaultPolicy().Cutoffs(now.AddDate(0, 0, days)), 100)
		require.NoError(t, err)
	}

	suppressed()
	erase(29)
	require.Equal(t, 2, noted())
	erase(31)
	require.Zero(t, noted())
	suppressed()
	require.Zero(t, f.count(t, "SELECT count(*) FROM integrity_dismissals WHERE key LIKE '%decoy%'"))
}
