package event

import (
	"slices"
	"testing"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/teamChallengeRepo"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventExerciseModel "github.com/cybericebox/platform/backend/internal/model/eventExercise"
	taskAccessModel "github.com/cybericebox/platform/backend/internal/model/taskAccess"
)

// A tag may give a task away: a module carries none until the board is told the event shows them, and a closed module
// never carries any.
func TestModuleTagsAreGivenOnlyOnDemandAndNeverForClosedModules(t *testing.T) {
	open := teamChallengeRepo.BigTaskOfTeam{ID: uuid.Must(uuid.NewV7()), Name: "Open", Tags: []string{"web"},
		Stage: eventModel.StagePhaseOpen, Place: teamChallengeRepo.Place{AfterDone: true}}
	closed := open
	closed.ID, closed.Name = uuid.Must(uuid.NewV7()), "Closed"
	closed.Place = teamChallengeRepo.Place{OpenMode: eventExerciseModel.OpenByButton, AfterDone: true}
	access := teamAccess{Status: eventModel.LifecycleStarted, Started: true}

	views, _ := bigTaskViews([]teamChallengeRepo.BigTaskOfTeam{open, closed}, access, time.Now())
	if len(views) != 2 || views[0].State != string(taskAccessModel.BigTaskOpen) || views[1].State != string(taskAccessModel.BigTaskClosed) {
		t.Fatalf("unexpected board: %+v", views)
	}
	if views[0].Tags != nil || views[1].Tags != nil {
		t.Fatalf("tags given without the setting: %v %v", views[0].Tags, views[1].Tags)
	}
	showTags(views)
	if !slices.Equal(views[0].Tags, []string{"web"}) || views[1].Tags != nil {
		t.Fatalf("tags with the setting: %v %v", views[0].Tags, views[1].Tags)
	}
}
