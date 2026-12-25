package event

import (
	"testing"

	"github.com/gofrs/uuid"

	eventContentModel "github.com/cybericebox/platform/backend/internal/model/eventContent"
)

func TestPagesShowingScreenNamesPublishedAndDraftPages(t *testing.T) {
	screen, other := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	block := func(id uuid.UUID) eventContentModel.Document {
		return eventContentModel.Document{Blocks: []eventContentModel.Block{{ID: "r", Type: eventContentModel.BlockResults, ScreenID: id.String()}}}
	}
	pages := []eventContentModel.Page{
		{Title: "Results", Document: block(screen)},
		{Title: "Draft only", Document: eventContentModel.Document{}, Draft: &eventContentModel.PageDraft{Document: block(screen)}},
		{Title: "Another screen", Document: block(other)},
		{Title: "Plain"},
	}
	got := pagesShowingScreen(pages, screen)
	if len(got) != 2 || got[0] != "Draft only" || got[1] != "Results" {
		t.Fatalf("pages = %v", got)
	}
	if len(pagesShowingScreen(pages, uuid.Must(uuid.NewV7()))) != 0 {
		t.Fatal("an unused screen can go")
	}
}
