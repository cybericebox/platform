package event_test

import (
	"context"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

// The page of the jury names the tasks of the event by one query over every task: the task of a part that has not begun
// (and so is not shown to any team yet) is named to a juror too.
func TestFairPlayTasks_NoNameOfATaskNoTeamHasBeenGiven(t *testing.T) {
	f := newFairPlayFixture(t)
	opens := time.Now().Add(time.Hour).UTC().Truncate(time.Second)
	closes := opens.Add(time.Hour)
	f.setPlace(t, 1, &opens, &closes, nil)
	tasks, err := f.uc.FairPlayTasks(context.Background(), f.eventID)
	require.NoError(t, err)
	for _, task := range tasks {
		require.NotEqual(t, f.staticChallenge, task.ID, "the name of a task that no team can see yet is given to the jury")
	}
}

// A task a team has tried is named (a case may be about it), and so is one that a case names.
func TestFairPlayTasks_ATaskATeamHasTriedIsNamed(t *testing.T) {
	f := newFairPlayFixture(t)
	f.send(t, f.captainID, f.staticChallenge, "ICE{wrong}")
	tasks, err := f.uc.FairPlayTasks(context.Background(), f.eventID)
	require.NoError(t, err)
	var found bool
	for _, task := range tasks {
		if task.ID == f.staticChallenge {
			found = true
			require.NotEmpty(t, task.ModuleName, "the module of a task is named")
			require.False(t, task.ModuleID.IsNil())
		}
	}
	require.True(t, found, "a task with an attempt is not named")
}
