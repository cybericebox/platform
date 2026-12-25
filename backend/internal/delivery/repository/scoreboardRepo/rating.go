package scoreboardRepo

import (
	"context"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
)

// RatingCell is one row of the overall rating read: a counted team in one part it takes part in, with the overall rating
// and place of the team repeated on each of its rows. StageID is nil for a team that takes part in no part (one row).
type RatingCell struct {
	TeamID  uuid.UUID
	StageID *uuid.UUID
	// Weight and Points are the weight of the part and the points of the team in it; PartRating is 0..100, PartPlace
	// the place of the team inside the part (0 when the team is not in it).
	Weight          int32
	Points          int64
	PartLastSolveAt *time.Time
	PartRating      float64
	PartPlace       int32
	// OverallRating is 0..100; OverallPlace is decided on the exact numbers: ties go to the earlier last solve, then the team id.
	OverallRating      float64
	OverallLastSolveAt *time.Time
	OverallPlace       int32
}

// RatingCells reads the overall rating as of the cut (nil: now) in one statement, ordered by the overall place.
func (r *Repository) RatingCells(ctx context.Context, eventID uuid.UUID, cut Cut) ([]RatingCell, error) {
	at, _ := cut.params()
	rows, err := r.q.ListEventRatingCells(ctx, postgres.ListEventRatingCellsParams{EventID: eventID, Cutoff: at})
	if err != nil {
		return nil, err
	}
	out := make([]RatingCell, 0, len(rows))
	for _, row := range rows {
		cell := RatingCell{TeamID: row.TeamID, Weight: row.Weight, Points: row.Points, PartLastSolveAt: solveTime(row.PartLastSolveAt), PartRating: row.PartRating, PartPlace: row.PartPlace,
			OverallRating: row.OverallRating, OverallLastSolveAt: solveTime(row.OverallLastSolveAt), OverallPlace: row.OverallPlace}
		if row.StageID != uuid.Nil {
			id := row.StageID
			cell.StageID = &id
		}
		out = append(out, cell)
	}
	return out, nil
}

// solveTime turns the epoch the query uses for "no solve" back into nil.
func solveTime(at time.Time) *time.Time {
	if at.IsZero() || at.Unix() == 0 {
		return nil
	}
	return &at
}
