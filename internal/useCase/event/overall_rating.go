package event

import (
	"context"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/backend/internal/delivery/repository/scoreboardRepo"
	"github.com/cybericebox/backend/internal/model"
)

// RatingPartView is the standing of one team in one part: the points, the rating 0..100 against the best counted team of
// the part, and the place inside the part.
type RatingPartView struct {
	PartID uuid.UUID
	Weight int32
	Points int64
	Rating float64
	Place  int32
}

// RatingEntryView is one counted team in the overall rating of an event (the cumulative rating). Parts lists the parts the
// team takes part in, in the order the read gave them; a team in no part has none and rates 0.
type RatingEntryView struct {
	TeamID      uuid.UUID
	Place       int32
	Rating      float64
	LastSolveAt *time.Time
	Parts       []RatingPartView
}

// overallRating ranks the counted teams by the overall rating as of cutoff (nil = live): one statement behind the shared
// per-revision cache, so every viewer of one revision shares one read. Nothing about it is stored.
func (u *EventUseCase) overallRating(ctx context.Context, scores scoreReader, eventID uuid.UUID, cutoff *time.Time) ([]RatingEntryView, error) {
	cells, err := scores.RatingCells(ctx, eventID, scoreboardRepo.Cut{At: cutoff})
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to read the overall rating").Err()
	}
	return ratingEntries(cells), nil
}

// ratingEntries groups the rows of the read per team; the rows come ordered by the overall place.
func ratingEntries(cells []scoreboardRepo.RatingCell) []RatingEntryView {
	out := make([]RatingEntryView, 0)
	at := map[uuid.UUID]int{}
	for _, cell := range cells {
		i, seen := at[cell.TeamID]
		if !seen {
			i = len(out)
			at[cell.TeamID] = i
			out = append(out, RatingEntryView{TeamID: cell.TeamID, Place: cell.OverallPlace, Rating: cell.OverallRating, LastSolveAt: cell.OverallLastSolveAt, Parts: []RatingPartView{}})
		}
		if cell.StageID != nil {
			out[i].Parts = append(out[i].Parts, RatingPartView{PartID: *cell.StageID, Weight: cell.Weight, Points: cell.Points, Rating: cell.PartRating, Place: cell.PartPlace})
		}
	}
	return out
}
