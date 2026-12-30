package exercise

import (
	"testing"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/exerciseRepo"
)

// The mark of a never published module is read from its draft: only whoever sees the draft gets it.
func TestDraftFitFollowsTheRightToSeeTheDraft(t *testing.T) {
	id := uuid.Must(uuid.NewV7())
	for name, c := range map[string]struct {
		scope     string
		viewDraft bool
		ofDraft   bool
		shown     bool
	}{
		"reader of a published one": {"catalog", false, false, true},
		"reader of a draft":         {"catalog", false, true, false},
		"author of a draft":         {"catalog", true, true, true},
		"module of an event":        {"event", false, true, true},
	} {
		view := &ExerciseScopeView{Scope: c.scope, Fit: "competition", StateTask: "port"}
		view.Permissions.CanViewDraft = c.viewDraft
		applyByPermission([]*ExerciseScopeView{view}, []uuid.UUID{id}, map[uuid.UUID]exerciseRepo.CardExtras{id: {OfDraft: c.ofDraft}})
		if shown := view.Fit != "" && view.StateTask != ""; shown != c.shown {
			t.Errorf("%s: shown %v, want %v", name, shown, c.shown)
		}
	}
}
