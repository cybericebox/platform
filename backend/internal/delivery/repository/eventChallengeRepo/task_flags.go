package eventChallengeRepo

import (
	"context"
	"time"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	eventExerciseModel "github.com/cybericebox/platform/backend/internal/model/eventExercise"
)

// ModuleShowing is one active module: its setting, when it shows (nil: not known) and how many of its tasks are not
// hidden one by one.
type ModuleShowing struct {
	ID       uuid.UUID
	OpenMode eventExerciseModel.OpenMode
	ShownAt  *time.Time
	Tasks    int
}

// ModuleNotice claims one notice for one start moment.
type ModuleNotice struct{ Day, Hour, Start *time.Time }

// TaskHints counts the tasks that have hints and those that show them.
func (r *Repository) TaskHints(ctx context.Context, eventID uuid.UUID) (withHints, enabled int, err error) {
	row, err := r.q.CountEventTaskHints(ctx, eventID)
	if err != nil {
		return 0, 0, err
	}
	return int(row.WithHints), int(row.Enabled), nil
}

// SetHintsForEvent switches the hints of every task that has them; returns how many changed.
func (r *Repository) SetHintsForEvent(ctx context.Context, eventID uuid.UUID, enabled bool) (int64, error) {
	return r.q.SetEventHintsEnabled(ctx, postgres.SetEventHintsEnabledParams{Enabled: enabled, EventID: eventID})
}

// Modules lists the active modules of the event.
func (r *Repository) Modules(ctx context.Context, eventID uuid.UUID) ([]ModuleShowing, error) {
	rows, err := r.q.ListEventModuleShowing(ctx, eventID)
	if err != nil {
		return nil, err
	}
	out := make([]ModuleShowing, 0, len(rows))
	for _, row := range rows {
		out = append(out, ModuleShowing{ID: row.ID, OpenMode: eventExerciseModel.OpenMode(row.OpenMode), ShownAt: knownTime(row.ShownAt), Tasks: int(row.Tasks)})
	}
	return out, nil
}

// MarkModuleNotice records a notice; false when it was recorded already.
func (r *Repository) MarkModuleNotice(ctx context.Context, eventID uuid.UUID, n ModuleNotice) (bool, error) {
	count, err := r.q.MarkEventModuleNotice(ctx, postgres.MarkEventModuleNoticeParams{EventID: eventID,
		DayFor: nullableTime(n.Day), HourFor: nullableTime(n.Hour), StartFor: nullableTime(n.Start)})
	return count == 1, err
}

// EventsNearStart are the events whose start is within a day ahead or an hour behind.
func (r *Repository) EventsNearStart(ctx context.Context, now time.Time) ([]uuid.UUID, error) {
	return r.q.ListEventsNearStart(ctx, now)
}

// knownTime reads a moment a query answers with the epoch when it is not known.
func knownTime(value time.Time) *time.Time {
	if value.Unix() <= 0 {
		return nil
	}
	return &value
}

func nullableTime(value *time.Time) pgtype.Timestamptz {
	if value == nil {
		return pgtype.Timestamptz{}
	}
	return pgtype.Timestamptz{Time: *value, Valid: true}
}
