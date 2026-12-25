package event

import (
	"testing"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/scoreboardRepo"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventConfigModel "github.com/cybericebox/platform/backend/internal/model/eventConfig"
)

func ratingFixture() (red, blue, green uuid.UUID, cells []scoreboardRepo.RatingCell, stages []eventModel.Stage, board []ScoreboardEntryView) {
	red, blue, green = uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	one, two := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	cells = []scoreboardRepo.RatingCell{
		{TeamID: red, StageID: &one, Weight: 3, Points: 200, PartRating: 100, PartPlace: 1, OverallRating: 80, OverallPlace: 1},
		{TeamID: red, StageID: &two, Weight: 1, Points: 20, PartRating: 20, PartPlace: 2, OverallRating: 80, OverallPlace: 1},
		{TeamID: blue, StageID: &one, Weight: 3, Points: 100, PartRating: 50, PartPlace: 2, OverallRating: 72.5, OverallPlace: 2},
		{TeamID: blue, StageID: &two, Weight: 1, Points: 100, PartRating: 100, PartPlace: 1, OverallRating: 72.5, OverallPlace: 2},
		{TeamID: green, OverallRating: 0, OverallPlace: 3}, // takes part in no part
	}
	stages = []eventModel.Stage{{ID: one, Name: "Qualifying", RatingWeight: 3}, {ID: two, Name: "Final", RatingWeight: 1}}
	board = []ScoreboardEntryView{{TeamID: red, TeamName: "Red", Points: 220}, {TeamID: blue, TeamName: "Blue", Points: 200}, {TeamID: green, TeamName: "Green"}}
	return
}

func TestRatingEntriesGroupTheRowsPerTeam(t *testing.T) {
	red, _, green, cells, _, _ := ratingFixture()
	entries := ratingEntries(cells)
	if len(entries) != 3 || entries[0].TeamID != red || len(entries[0].Parts) != 2 {
		t.Fatalf("entries = %+v", entries)
	}
	if entries[2].TeamID != green || entries[2].Parts == nil || len(entries[2].Parts) != 0 {
		t.Fatalf("a team in no part has an empty list: %+v", entries[2])
	}
}

func TestBuildRatingNamesTheCountingPartsAndKeepsTheNumbers(t *testing.T) {
	_, _, _, cells, stages, board := ratingFixture()
	view := buildRating(ratingEntries(cells), stages, board, eventConfigModel.ResultsSettings{}, everything, nil, true)
	if view == nil || len(view.Scopes) != 2 || view.Scopes[0].Name != "Qualifying" || view.Scopes[0].Weight != 3 {
		t.Fatalf("scopes = %+v", view)
	}
	first := view.Entries[0]
	if first.TeamName != "Red" || first.Points != 220 || first.Rating != 80 || len(first.Parts) != 2 {
		t.Fatalf("first row = %+v", first)
	}
}

func TestBuildRatingWithoutACountingPartIsAbsent(t *testing.T) {
	red := uuid.Must(uuid.NewV7())
	cells := []scoreboardRepo.RatingCell{{TeamID: red, OverallPlace: 1}}
	if view := buildRating(ratingEntries(cells), nil, nil, eventConfigModel.ResultsSettings{}, everything, nil, true); view != nil {
		t.Fatalf("an event without counting parts keeps the plain table: %+v", view)
	}
}

func TestBuildRatingHidesWhatTheReaderMayNotSee(t *testing.T) {
	red, blue, _, cells, stages, board := ratingFixture()
	hidden := false
	stages[1].ShowOwnPoints = &hidden // the final takes the own points back
	vis := participantVisibility{solves: eventConfigModel.SolvesNames, ownPoints: true, detail: eventConfigModel.DetailFull, team: eventConfigModel.TeamDetailFull}

	view := buildRating(ratingEntries(cells), stages, board, eventConfigModel.ResultsSettings{}, vis, &blue, true)
	var own RatingRowView
	for _, row := range view.Entries {
		if row.TeamID == blue {
			own = row
		}
	}
	if len(own.Parts) != 1 || own.Rating != 72.5 {
		t.Fatalf("the own cell of the part that hides it is left out, the total stays: %+v", own)
	}
	if got := view.Entries[0]; got.TeamID != red || len(got.Parts) != 2 {
		t.Fatalf("others keep their cells: %+v", got)
	}

	vis.ownPoints = false
	view = buildRating(ratingEntries(cells), stages, board, eventConfigModel.ResultsSettings{}, vis, &blue, true)
	for _, row := range view.Entries {
		if row.TeamID == blue && (row.Place != 0 || row.Rating != 0 || row.Points != 0 || len(row.Parts) != 0) {
			t.Fatalf("the own total and place are withheld: %+v", row)
		}
	}
}

func TestBuildRatingRowsLimitKeepsTheOwnRow(t *testing.T) {
	_, _, green, cells, stages, board := ratingFixture()
	one := int32(1)
	view := buildRating(ratingEntries(cells), stages, board, eventConfigModel.ResultsSettings{RowsLimit: &one}, everything, &green, true)
	if len(view.Entries) != 2 || view.Entries[1].TeamID != green {
		t.Fatalf("the top row and the own row: %+v", view.Entries)
	}
	view = buildRating(ratingEntries(cells), stages, board, eventConfigModel.ResultsSettings{RowsLimit: &one}, everything, &green, false)
	if len(view.Entries) != 3 {
		t.Fatalf("the screen is not limited: %+v", view.Entries)
	}
}
