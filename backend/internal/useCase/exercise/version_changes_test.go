package exercise

import (
	"slices"
	"testing"

	"github.com/gofrs/uuid"

	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
)

// The reviewer's list names what was added, removed and changed, and never a value.
func TestCompareVersions(t *testing.T) {
	kept, gone, added := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	web := uuid.Must(uuid.NewV7())
	version := func(name string, image string, tasks ...exerciseModel.Task) exerciseModel.ExerciseVersion {
		return exerciseModel.ExerciseVersion{Name: name, Variants: []exerciseModel.Variant{{Tasks: tasks,
			Topology: exerciseModel.Topology{Devices: []exerciseModel.Device{{ID: web, Name: "web", Image: image}}}}}}
	}
	before := version("Web", "nginx:1", exerciseModel.Task{ID: kept, Name: "Find", Check: exerciseModel.TextCheck("old")}, exerciseModel.Task{ID: gone, Name: "Old"})
	after := version("Web 2", "nginx:2", exerciseModel.Task{ID: kept, Name: "Find", Check: exerciseModel.TextCheck("new")}, exerciseModel.Task{ID: added, Name: "New"})

	var out VersionChanges
	compareVersions(&before, after, &out)
	if !slices.Equal(out.Card, []string{"name"}) {
		t.Errorf("card %v", out.Card)
	}
	got := map[string]string{}
	for _, task := range out.Tasks {
		got[task.Name] = task.Change
		if task.Name == "Find" && !slices.Equal(task.Fields, []string{"answer"}) {
			t.Errorf("fields %v", task.Fields)
		}
	}
	if got["Find"] != "changed" || got["Old"] != "removed" || got["New"] != "added" {
		t.Errorf("tasks %v", got)
	}
	if !out.Stand.Changed || len(out.Stand.Devices) != 1 || out.Stand.Devices[0].Change != "changed" {
		t.Errorf("stand %+v", out.Stand)
	}

	var first VersionChanges
	compareVersions(nil, after, &first)
	if len(first.Tasks) != 2 || first.Tasks[0].Change != "added" || len(first.Card) != 0 {
		t.Errorf("without a base everything is added: %+v", first)
	}
}
