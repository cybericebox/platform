package event

import (
	"sort"

	"github.com/gofrs/uuid"

	eventContentModel "github.com/cybericebox/platform/backend/internal/model/eventContent"
)

// pagesShowingScreen: titles of the pages whose published document or draft
// has a results block of this screen.
func pagesShowingScreen(pages []eventContentModel.Page, screenID uuid.UUID) []string {
	var titles []string
	for _, page := range pages {
		shown := hasResultsOf(page.Document, screenID)
		if page.Draft != nil && hasResultsOf(page.Draft.Document, screenID) {
			shown = true
		}
		if shown {
			titles = append(titles, page.Title)
		}
	}
	sort.Strings(titles)
	return titles
}

func hasResultsOf(document eventContentModel.Document, screenID uuid.UUID) bool {
	for _, id := range document.ResultScreenIDs() {
		if id == screenID {
			return true
		}
	}
	return false
}
