package eventChallengeRepo

import (
	"context"
	"errors"
	"time"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/cybericebox/backend/internal/delivery/repository/postgres"
)

// TaskFlag is one task of an active set: whether it is shown, what decides if a hidden one counts, and its hints.
type TaskFlag struct {
	ID, EventExerciseID uuid.UUID
	Published           bool
	HasHints            bool
	HintsEnabled        bool
	// OpenAt is the time the organisers set for the set to open; nil when it has none.
	OpenAt *time.Time
	// PartOpensAt is nil for a set outside the parts.
	PartOpensAt        *time.Time
	PartOpensWithEvent bool
	PartStartMode      int16
	PartStartedAt      *time.Time
}

// HiddenTaskState is what the organisers were told and what they declared intended.
type HiddenTaskState struct {
	DaySentFor, HourSentFor, StartSentFor *time.Time
	IntendedIDs                           []uuid.UUID
}

// HiddenTaskNotice claims one notice for one start moment.
type HiddenTaskNotice struct{ Day, Hour, Start *time.Time }

// TaskFlags lists the tasks of the event's active sets.
func (r *Repository) TaskFlags(ctx context.Context, eventID uuid.UUID) ([]TaskFlag, error) {
	rows, err := r.q.ListEventTaskFlags(ctx, eventID)
	if err != nil {
		return nil, err
	}
	out := make([]TaskFlag, 0, len(rows))
	for _, row := range rows {
		out = append(out, TaskFlag{ID: row.ID, EventExerciseID: row.EventExerciseID, Published: row.Published, HasHints: row.HasHints,
			HintsEnabled: row.HintsEnabled, OpenAt: optionalTime(row.OpenAt), PartOpensAt: optionalTime(row.PartOpensAt),
			PartOpensWithEvent: row.PartOpensWithEvent, PartStartMode: row.PartStartMode, PartStartedAt: optionalTime(row.PartStartedAt)})
	}
	return out, nil
}

// SetHintsForEvent switches the hints of every task that has them; returns how many changed.
func (r *Repository) SetHintsForEvent(ctx context.Context, eventID uuid.UUID, enabled bool) (int64, error) {
	return r.q.SetEventHintsEnabled(ctx, postgres.SetEventHintsEnabledParams{Enabled: enabled, EventID: eventID})
}

// HiddenState is empty when nothing was told or declared yet.
func (r *Repository) HiddenState(ctx context.Context, eventID uuid.UUID) (HiddenTaskState, error) {
	row, err := r.q.GetEventHiddenTaskState(ctx, eventID)
	if errors.Is(err, pgx.ErrNoRows) {
		return HiddenTaskState{}, nil
	}
	if err != nil {
		return HiddenTaskState{}, err
	}
	return HiddenTaskState{DaySentFor: optionalTime(row.DaySentFor), HourSentFor: optionalTime(row.HourSentFor),
		StartSentFor: optionalTime(row.StartSentFor), IntendedIDs: row.IntendedIds}, nil
}

func (r *Repository) SetHiddenIntended(ctx context.Context, eventID uuid.UUID, ids []uuid.UUID) error {
	return r.q.SetEventHiddenTasksIntended(ctx, postgres.SetEventHiddenTasksIntendedParams{EventID: eventID, IntendedIds: ids})
}

// MarkHiddenNotice records a notice; false when it was recorded already.
func (r *Repository) MarkHiddenNotice(ctx context.Context, eventID uuid.UUID, n HiddenTaskNotice) (bool, error) {
	count, err := r.q.MarkEventHiddenTasksNotice(ctx, postgres.MarkEventHiddenTasksNoticeParams{EventID: eventID,
		DayFor: nullableTime(n.Day), HourFor: nullableTime(n.Hour), StartFor: nullableTime(n.Start)})
	return count == 1, err
}

// EventsNearStart are the events whose start is within a day ahead or an hour behind.
func (r *Repository) EventsNearStart(ctx context.Context, now time.Time) ([]uuid.UUID, error) {
	return r.q.ListEventsNearStart(ctx, now)
}

func nullableTime(value *time.Time) pgtype.Timestamptz {
	if value == nil {
		return pgtype.Timestamptz{}
	}
	return pgtype.Timestamptz{Time: *value, Valid: true}
}
