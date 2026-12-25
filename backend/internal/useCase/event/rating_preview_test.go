package event

import (
	"testing"

	"github.com/gofrs/uuid"
)

func previewEntries() ([]RatingEntryView, map[uuid.UUID]string, []uuid.UUID) {
	ids := make([]uuid.UUID, 5)
	names := map[uuid.UUID]string{}
	for i := range ids {
		ids[i] = uuid.Must(uuid.NewV7())
		names[ids[i]] = string(rune('A' + i))
	}
	part := uuid.Must(uuid.NewV7())
	// places 1..5; the third, fourth and fifth are equal in rating (the earlier last solve put them in this order)
	ratings := []float64{90, 70, 50, 50, 50}
	entries := make([]RatingEntryView, 0, len(ids))
	for i, id := range ids {
		entries = append(entries, RatingEntryView{TeamID: id, Place: int32(i + 1), Rating: ratings[i], Parts: []RatingPartView{{PartID: part, Place: int32(i + 1), Rating: ratings[i], Points: int64(100 - i)}}})
	}
	return entries, names, ids
}

func TestRatingPreviewTakesTheFirstPlacesAndOnlyNamesTheEqualOnes(t *testing.T) {
	entries, names, ids := previewEntries()
	view := cutRatingPreview(entries, names, RatingPreviewInput{Top: 3})
	if len(view.Teams) != 3 || view.Teams[2].TeamID != ids[2] || view.Total != 5 {
		t.Fatalf("the first three places: %+v", view)
	}
	if len(view.TiedAtBoundary) != 2 || view.TiedAtBoundary[0].TeamID != ids[3] || view.TiedAtBoundary[1].TeamID != ids[4] {
		t.Fatalf("the teams equal to the third are named, not taken: %+v", view.TiedAtBoundary)
	}
	view = cutRatingPreview(entries, names, RatingPreviewInput{Top: 2})
	if len(view.Teams) != 2 || len(view.TiedAtBoundary) != 0 {
		t.Fatalf("nothing is equal at the border of two: %+v", view)
	}
	view = cutRatingPreview(entries, names, RatingPreviewInput{Top: 50})
	if len(view.Teams) != 5 || len(view.TiedAtBoundary) != 0 {
		t.Fatalf("more places than teams: %+v", view)
	}
}

func TestRatingPreviewByMinimalRatingAndByPart(t *testing.T) {
	entries, names, ids := previewEntries()
	minimal := 60.0
	view := cutRatingPreview(entries, names, RatingPreviewInput{MinRating: &minimal})
	if len(view.Teams) != 2 || len(view.TiedAtBoundary) != 0 {
		t.Fatalf("90 and 70 reach 60: %+v", view)
	}
	part := entries[0].Parts[0].PartID
	_ = ids
	view = cutRatingPreview(entries, names, RatingPreviewInput{FromPartID: &part, Top: 1})
	if len(view.Teams) != 1 || view.Teams[0].Points != 100 || view.FromPartID == nil {
		t.Fatalf("the part's own points and places: %+v", view)
	}
	other := uuid.Must(uuid.NewV7())
	view = cutRatingPreview(entries, names, RatingPreviewInput{FromPartID: &other, Top: 1})
	if len(view.Teams) != 0 || view.Total != 0 {
		t.Fatalf("a part nobody is in ranks nobody: %+v", view)
	}
}
