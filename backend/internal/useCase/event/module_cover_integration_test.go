package event_test

import (
	"context"
	"testing"

	"github.com/stretchr/testify/require"
)

// The organiser's module list carries the generated cover a participant gets for the same module.
func TestManageModuleListCarriesTheParticipantsCover(t *testing.T) {
	f := newFlagAttemptFixture(t)
	task := f.mainBigTask(t)
	require.NotNil(t, task.Cover)

	modules, err := f.uc.ListEventExercises(context.Background(), f.eventID)
	require.NoError(t, err)
	for _, module := range modules {
		if module.ID == task.ID {
			require.Equal(t, task.Cover, module.Cover)
			return
		}
	}
	t.Fatal("the module is not on the organiser's list")
}
