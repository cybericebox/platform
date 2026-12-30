// Package eventTaskMarkRepo keeps the "this task is wrong" marks organisers leave on the tasks of their events.
package eventTaskMarkRepo

import (
	"context"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	eventChallengeModel "github.com/cybericebox/platform/backend/internal/model/eventChallenge"
)

type Queries interface {
	SetExerciseTaskMark(context.Context, postgres.SetExerciseTaskMarkParams) (int64, error)
	ClearExerciseTaskMark(context.Context, postgres.ClearExerciseTaskMarkParams) (int64, error)
	ListStandingExerciseTaskMarks(context.Context, uuid.UUID) ([]postgres.ListStandingExerciseTaskMarksRow, error)
}

type Repository struct{ q Queries }

func New(q Queries) *Repository { return &Repository{q: q} }

// Set marks a task of the event; 0 rows: the event has no such task.
func (r *Repository) Set(ctx context.Context, eventID, eventExerciseID, challengeID uuid.UUID, comment string, by uuid.UUID, at time.Time) (int64, error) {
	id, err := uuid.NewV7()
	if err != nil {
		return 0, err
	}
	return r.q.SetExerciseTaskMark(ctx, postgres.SetExerciseTaskMarkParams{ID: id, EventID: eventID, EventExerciseID: eventExerciseID, EventChallengeID: challengeID,
		Comment: comment, MarkedBy: person(by), MarkedAt: at})
}

// Clear takes the standing mark off; the row stays. 0 rows: there was none.
func (r *Repository) Clear(ctx context.Context, eventID, challengeID, by uuid.UUID, at time.Time) (int64, error) {
	return r.q.ClearExerciseTaskMark(ctx, postgres.ClearExerciseTaskMarkParams{EventID: eventID, EventChallengeID: challengeID, ClearedBy: person(by), ClearedAt: at})
}

// Standing lists the marks the tasks of the event carry now.
func (r *Repository) Standing(ctx context.Context, eventID uuid.UUID) ([]eventChallengeModel.WrongMark, error) {
	rows, err := r.q.ListStandingExerciseTaskMarks(ctx, eventID)
	if err != nil {
		return nil, err
	}
	out := make([]eventChallengeModel.WrongMark, 0, len(rows))
	for _, row := range rows {
		out = append(out, eventChallengeModel.WrongMark{ChallengeID: row.EventChallengeID, Comment: row.Comment, MarkedAt: row.MarkedAt})
	}
	return out, nil
}

func person(id uuid.UUID) uuid.NullUUID { return uuid.NullUUID{UUID: id, Valid: id != uuid.Nil} }
