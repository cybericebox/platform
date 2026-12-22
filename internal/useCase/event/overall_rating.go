package event

import (
	"context"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/backend/internal/delivery/repository/eventResultRepo"
	"github.com/cybericebox/backend/internal/delivery/repository/scoreboardRepo"
	"github.com/cybericebox/backend/internal/model"
	eventModel "github.com/cybericebox/backend/internal/model/event"
	eventConfigModel "github.com/cybericebox/backend/internal/model/eventConfig"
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

// RatingScopeView is one part that counts in the overall rating at the moment of the read: it has begun and has weight.
type RatingScopeView struct {
	PartID uuid.UUID
	// Name is the organizer's own text.
	Name   string
	Weight int32
}

// RatingRowView is one team in the overall rating as a reader may see it. Rating is 0..100; Points are the points of the
// whole event (the table of results beside it); Parts are the standings of the team in the parts it takes part in.
type RatingRowView struct {
	Place      int32
	TeamID     uuid.UUID
	TeamName   string
	NameIsReal bool
	NameHidden bool
	Rating     float64
	Points     int64
	Parts      []RatingPartView
}

// ResultsRatingView is the overall rating of the event inside a results snapshot. It is absent while no part counts (an
// event without parts keeps today's table alone).
type ResultsRatingView struct {
	Scopes  []RatingScopeView
	Entries []RatingRowView
}

// stagesAt reads the parts of the event through the shared per-revision cache (a changed part moves the revision).
func (r revisionScores) stagesAt(ctx context.Context, eventID uuid.UUID) ([]eventModel.Stage, error) {
	return cachedBoard(ctx, r.u.resultsCache, r.key("stages", eventID, scoreboardRepo.Cut{}), func(ctx context.Context) ([]eventModel.Stage, error) {
		return r.u.stages.List(ctx, eventID)
	})
}

// countsInRating tells whether a part is in the overall rating at the moment: a tasks part that has begun, with weight.
func countsInRating(stage eventModel.Stage, at time.Time) bool {
	return stage.Kind == eventModel.StageKindTasks && stage.RatingWeight > 0 && eventModel.StagePhaseAt(&stage, at) != eventModel.StagePhaseUpcoming
}

// readsRating: does this subscription's reader get the overall rating now. A screen reads it only when its table asks for it,
// and nobody reads it while no part counts. One solve moves the best score of a part and so every rating, so a change that can
// move a score is sent to such a reader as a reload, never as a delta.
func (s *LiveResultsStream) readsRating(ctx context.Context, revision int64) (bool, string, error) {
	if s.scope.cut && !s.needs.Rating {
		return false, "", nil
	}
	stages, err := revisionScores{u: s.u, revision: revision}.stagesAt(ctx, s.eventID)
	if err != nil {
		return false, "", model.ErrPlatform.WithError(err).WithMessage("Failed to list event stages").Err()
	}
	parts := countingParts(stages, s.u.resultsCache.now())
	return parts != "", parts, nil
}

// countingParts names the set of parts that count in the overall rating at the moment (id and weight, in time order); empty
// when none does. It is part of the cache key of the rating and a change of it makes a stream reload its snapshot: a part that
// begins by its schedule without a solve moves neither the revision nor any other thing the results are cached by.
func countingParts(stages []eventModel.Stage, at time.Time) string {
	var out strings.Builder
	for _, stage := range stages {
		if countsInRating(stage, at) {
			fmt.Fprintf(&out, "%s=%d;", stage.ID, stage.RatingWeight)
		}
	}
	return out.String()
}

// ratingStaleness: the changes that can move a score.
func movesScore(kind eventResultRepo.ChangeKind) bool {
	switch kind {
	case eventResultRepo.ChangeTeamChallengeSolved, eventResultRepo.ChangeTeamChallengeUnsolved, eventResultRepo.ChangeScoreboardRecalculated:
		return true
	}
	return false
}

// ratingSnapshot is the overall rating a snapshot carries: the shared read of the revision, the names and the whole-event points
// of the scoreboard, cut to what the reader may see (the page rows limit, the own-points setting of the event and of each
// part, the detail level). nil when no part counts.
func (u *EventUseCase) ratingSnapshot(ctx context.Context, scores revisionScores, eventID uuid.UUID, cutoff *time.Time, board []ScoreboardEntryView,
	settings eventConfigModel.ResultsSettings, vis participantVisibility, own *uuid.UUID, limited, hideChosen bool) (*ResultsRatingView, error) {
	stages, err := scores.stagesAt(ctx, eventID)
	if err != nil {
		return nil, model.ErrPlatform.WithError(err).WithMessage("Failed to list event stages").Err()
	}
	// An event without a counting part never runs the rating read: its snapshot costs what it cost before.
	at := scores.u.resultsCache.now()
	if cutoff != nil {
		at = *cutoff
	}
	scores.parts = countingParts(stages, at)
	if scores.parts == "" {
		return nil, nil
	}
	entries, err := u.overallRating(ctx, scores, eventID, cutoff)
	if err != nil {
		return nil, err
	}
	if hideChosen {
		entries = withoutSecretParts(entries, secretParts(stages, at))
	}
	return buildRating(entries, stages, board, settings, vis, own, limited), nil
}

// secretParts are the parts for chosen teams that are not over: a public reader is not told they exist, so neither their names
// nor the standings in them reach a public table. The overall rating still counts them (it is the same number for everybody).
func secretParts(stages []eventModel.Stage, at time.Time) map[uuid.UUID]bool {
	out := map[uuid.UUID]bool{}
	for _, stage := range stages {
		if stage.ParticipantsMode == eventModel.ParticipantsChosen && eventModel.StagePhaseAt(&stage, at) != eventModel.StagePhaseClosed {
			out[stage.ID] = true
		}
	}
	return out
}

func withoutSecretParts(entries []RatingEntryView, secret map[uuid.UUID]bool) []RatingEntryView {
	if len(secret) == 0 {
		return entries
	}
	out := make([]RatingEntryView, len(entries))
	for i, entry := range entries {
		entry.Parts = slices.DeleteFunc(slices.Clone(entry.Parts), func(part RatingPartView) bool { return secret[part.PartID] })
		out[i] = entry
	}
	return out
}

// buildRating is the pure part of ratingSnapshot.
func buildRating(entries []RatingEntryView, stages []eventModel.Stage, board []ScoreboardEntryView, settings eventConfigModel.ResultsSettings,
	vis participantVisibility, own *uuid.UUID, limited bool) *ResultsRatingView {
	counted := map[uuid.UUID]eventModel.Stage{}
	for _, entry := range entries {
		for _, part := range entry.Parts {
			counted[part.PartID] = eventModel.Stage{}
		}
	}
	scopes := make([]RatingScopeView, 0, len(counted))
	for _, stage := range stages {
		if _, in := counted[stage.ID]; in {
			counted[stage.ID] = stage
			scopes = append(scopes, RatingScopeView{PartID: stage.ID, Name: stage.Name, Weight: int32(stage.RatingWeight)})
		}
	}
	if len(scopes) == 0 {
		return nil
	}
	named := make(map[uuid.UUID]ScoreboardEntryView, len(board))
	for _, row := range board {
		named[row.TeamID] = row
	}
	// a part may take back the own points of the team in its own setting; the event's setting is the default
	ownPartPoints := func(partID uuid.UUID) bool {
		if stage := counted[partID]; stage.ShowOwnPoints != nil {
			return *stage.ShowOwnPoints
		}
		return vis.ownPoints
	}
	rows := make([]RatingRowView, 0, len(entries))
	for _, entry := range entries {
		isOwn := own != nil && *own == entry.TeamID
		row := RatingRowView{Place: entry.Place, TeamID: entry.TeamID, Rating: entry.Rating, Parts: make([]RatingPartView, 0, len(entry.Parts))}
		if team, found := named[entry.TeamID]; found {
			row.TeamName, row.NameIsReal, row.NameHidden, row.Points = team.TeamName, team.NameIsReal, team.NameHidden, team.Points
		}
		for _, part := range entry.Parts {
			if vis.detail.Totals() {
				part.Points = 0
			}
			if isOwn && !ownPartPoints(part.PartID) {
				continue
			}
			row.Parts = append(row.Parts, part)
		}
		if isOwn && !vis.ownPoints {
			row.Place, row.Rating, row.Points, row.Parts = 0, 0, 0, []RatingPartView{}
		}
		rows = append(rows, row)
	}
	if settings.RowsLimit != nil && len(rows) > int(*settings.RowsLimit) && limited {
		kept := append(make([]RatingRowView, 0, *settings.RowsLimit+1), rows[:*settings.RowsLimit]...)
		for _, row := range rows[*settings.RowsLimit:] {
			if own != nil && *own == row.TeamID {
				kept = append(kept, row)
			}
		}
		rows = kept
	}
	return &ResultsRatingView{Scopes: scopes, Entries: rows}
}
