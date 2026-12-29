package event_test

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/retentionRepo"
	retentionModel "github.com/cybericebox/platform/backend/internal/model/retention"
)

// The list of exceptions is gone; the notes written into it before are still erased by retention.
func TestOldIntegrityDismissalNotesAreErased(t *testing.T) {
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
	insert("event", &f.eventID, "a")
	insert("exercise", nil, "b")
	noted := func() int { return f.count(t, "SELECT count(*) FROM integrity_dismissals WHERE note <> ''") }
	erase := func(days int) {
		_, err := retentionRepo.New(f.db.Queries).EraseDismissalNotes(ctx, retentionModel.DefaultPolicy().Cutoffs(now.AddDate(0, 0, days)), 100)
		require.NoError(t, err)
	}

	erase(29)
	require.Equal(t, 2, noted())
	erase(31)
	require.Zero(t, noted())
}
