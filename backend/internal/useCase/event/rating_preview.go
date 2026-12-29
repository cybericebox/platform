package event

import (
	"context"
	"slices"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/scoreboardRepo"
	repositoryTools "github.com/cybericebox/platform/backend/internal/delivery/repository/tools"
	"github.com/cybericebox/platform/backend/internal/model"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
)

// RatingPreviewInput asks who goes on: the first Top places of the overall rating (FromPartID nil) or of one part, or every team
// from MinRating up. Exactly one of Top and MinRating is given. TookPart asks instead for the teams that sent an answer in the part
// FromPartID: no places and no ratings, the list the copy from that part would take.
type RatingPreviewInput struct {
	FromPartID *uuid.UUID
	Top        int
	MinRating  *float64
	TookPart   bool
}

// RatingPreviewTeamView is one team of the preview as the organizer sees it.
type RatingPreviewTeamView struct {
	Place  int32
	TeamID uuid.UUID
	Name   string
	Rating float64
	Points int64
}

// RatingPreviewView is the list a part could take from the rating, as of now. Places are unambiguous (equal ratings: the earlier last
// solve first), so Teams are the first Top places and nothing else; TiedAtBoundary only NAMES the teams just outside the cut whose
// rating is equal to the last team inside, so the organizer may add them by hand. It is empty for a minimal rating.
type RatingPreviewView struct {
	FromPartID     *uuid.UUID
	Teams          []RatingPreviewTeamView
	TiedAtBoundary []RatingPreviewTeamView
	// Total is how many counted teams the source ranks.
	Total int
	// ResultsFrozen: the results the participants and the screen see are frozen; this list is as of now, not as of the freeze.
	ResultsFrozen bool
}

// PreviewStageTeamsFromRating reads the live rating (the organizer reads the table without the freeze) and cuts it. It writes nothing:
// the organizer applies the list through the ordinary choice of teams with the reason top_of_rating.
func (u *EventUseCase) PreviewStageTeamsFromRating(ctx context.Context, eventID, stageID uuid.UUID, in RatingPreviewInput) (RatingPreviewView, error) {
	if in.TookPart && (in.FromPartID == nil || in.Top != 0 || in.MinRating != nil) || !in.TookPart && ((in.Top > 0) == (in.MinRating != nil) || in.Top < 0) {
		return RatingPreviewView{}, eventModel.ErrEventRatingPreview.Err()
	}
	if _, err := u.stages.Get(ctx, eventID, stageID); err != nil {
		if repositoryTools.IsObjectNotFoundError(err) {
			return RatingPreviewView{}, eventModel.ErrEventStageNotFound.Err()
		}
		return RatingPreviewView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get the part").Err()
	}
	if in.FromPartID != nil {
		if _, err := u.stages.Get(ctx, eventID, *in.FromPartID); err != nil {
			if repositoryTools.IsObjectNotFoundError(err) {
				return RatingPreviewView{}, eventModel.ErrEventRatingPreview.Err()
			}
			return RatingPreviewView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to get the source part").Err()
		}
	}
	if in.TookPart {
		return u.previewTookPart(ctx, eventID, *in.FromPartID)
	}
	cells, err := u.scoreboard.RatingCells(ctx, eventID, scoreboardRepo.Cut{})
	if err != nil {
		return RatingPreviewView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to read the overall rating").Err()
	}
	board, err := u.scoreboard.List(ctx, eventID, scoreboardRepo.Cut{})
	if err != nil {
		return RatingPreviewView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to list event scoreboard").Err()
	}
	names := make(map[uuid.UUID]string, len(board))
	for _, row := range board {
		names[row.TeamID] = row.TeamName
	}
	view := cutRatingPreview(ratingEntries(cells), names, in)
	if shared, sharedErr := u.sharedResults(ctx, eventID); sharedErr == nil {
		view.ResultsFrozen = shared.policy(resultsViewer{manager: true}).freeze(time.Now(), false).Active
	}
	return view, nil
}

// previewTookPart is who sent an answer in a part, as the copy from it would take them.
func (u *EventUseCase) previewTookPart(ctx context.Context, eventID, partID uuid.UUID) (RatingPreviewView, error) {
	teams, err := u.stages.TookPart(ctx, eventID, partID)
	if err != nil {
		return RatingPreviewView{}, model.ErrPlatform.WithError(err).WithMessage("Failed to list the teams of the source part").Err()
	}
	view := RatingPreviewView{FromPartID: &partID, Teams: make([]RatingPreviewTeamView, 0, len(teams)), TiedAtBoundary: []RatingPreviewTeamView{}, Total: len(teams)}
	for _, team := range teams {
		view.Teams = append(view.Teams, RatingPreviewTeamView{TeamID: team.ID, Name: team.Name})
	}
	return view, nil
}

// cutRatingPreview is the pure part of the preview.
func cutRatingPreview(entries []RatingEntryView, names map[uuid.UUID]string, in RatingPreviewInput) RatingPreviewView {
	ranked := make([]RatingPreviewTeamView, 0, len(entries))
	for _, entry := range entries {
		if in.FromPartID == nil {
			ranked = append(ranked, RatingPreviewTeamView{Place: entry.Place, TeamID: entry.TeamID, Name: names[entry.TeamID], Rating: entry.Rating})
			continue
		}
		for _, part := range entry.Parts {
			if part.PartID == *in.FromPartID {
				ranked = append(ranked, RatingPreviewTeamView{Place: part.Place, TeamID: entry.TeamID, Name: names[entry.TeamID], Rating: part.Rating, Points: part.Points})
			}
		}
	}
	slices.SortFunc(ranked, func(a, b RatingPreviewTeamView) int { return int(a.Place) - int(b.Place) })
	out := RatingPreviewView{FromPartID: in.FromPartID, Teams: []RatingPreviewTeamView{}, TiedAtBoundary: []RatingPreviewTeamView{}, Total: len(ranked)}
	if in.MinRating != nil {
		for _, team := range ranked {
			if team.Rating >= *in.MinRating {
				out.Teams = append(out.Teams, team)
			}
		}
		return out
	}
	cut := min(in.Top, len(ranked))
	out.Teams = append(out.Teams, ranked[:cut]...)
	if cut == 0 {
		return out
	}
	last := ranked[cut-1].Rating
	for _, team := range ranked[cut:] {
		if team.Rating != last {
			break
		}
		out.TiedAtBoundary = append(out.TiedAtBoundary, team)
	}
	return out
}
