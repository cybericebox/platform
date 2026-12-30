package event

import (
	"testing"

	"github.com/gofrs/uuid"

	eventUseCase "github.com/cybericebox/platform/backend/internal/useCase/event"
)

// The demonstration's modules reach the site with their cover, story and files, as a team's do.
func TestPreviewBoardResponseCarriesTheModules(t *testing.T) {
	id := uuid.Must(uuid.NewV7())
	out := toPreviewBoardResponse(eventUseCase.PreviewBoard{BigTasks: []eventUseCase.PreviewBigTask{{ID: id, Name: "Module"}}})
	if len(out.BigTasks) != 1 || out.BigTasks[0].ID != id {
		t.Fatalf("modules are lost: %+v", out.BigTasks)
	}
}
