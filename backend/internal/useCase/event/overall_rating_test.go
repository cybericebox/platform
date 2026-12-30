package event

import (
	"testing"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/scoreboardRepo"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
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
	view := buildRating(ratingEntries(cells), stages, board)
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
	if view := buildRating(ratingEntries(cells), nil, nil); view != nil {
		t.Fatalf("an event without counting parts keeps the plain table: %+v", view)
	}
}
