package event_test

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/participantRepo"
	eventExerciseModel "github.com/cybericebox/platform/backend/internal/model/eventExercise"
	participantModel "github.com/cybericebox/platform/backend/internal/model/participant"
)

// A module the organizers have not shown gives a participant none of its tasks; those who run the event see them on
// their own board.
func TestHiddenModuleGivesParticipantsNothing(t *testing.T) {
	f, set := readySetFixture(t)
	ctx := context.Background()

	var captain uuid.UUID
	require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT captain_id FROM event_teams WHERE id = $1`, f.blueID).Scan(&captain))
	now := time.Now()
	member, ok, err := participantRepo.New(f.db.Queries).Upsert(ctx, participantModel.Participant{EventID: f.eventID, UserID: captain, Status: participantModel.StatusApproved, CreatedAt: now, DecidedAt: &now})
	require.NoError(t, err)
	require.True(t, ok)
	require.NoError(t, member.AssignTeam(f.blueID, participantModel.TeamRoleCaptain))
	_, err = participantRepo.New(f.db.Queries).AssignTeam(ctx, member)
	require.NoError(t, err)

	for _, later := range []eventExerciseModel.Showing{
		{OpenMode: eventExerciseModel.OpenNotChosen},
		{OpenMode: eventExerciseModel.OpenByButton},
		{OpenMode: eventExerciseModel.OpenAtTime, OpenAt: ptr(now.Add(30 * time.Minute))},
	} {
		_, err = f.uc.SetModulesShowing(ctx, f.eventID, []uuid.UUID{set.exerciseID}, later)
		require.NoError(t, err)
		if later.OpenMode == eventExerciseModel.OpenNotChosen {
			f.shiftLifecycle(t, -time.Minute, time.Hour)
		}
		f.pass(t)
		f.pass(t)

		board, err := f.uc.ListOwnBoard(ctx, f.eventID, captain)
		require.NoError(t, err)
		for _, task := range board.Challenges {
			require.NotContains(t, set.challenges, task.EventChallengeID, "mode %d: a task of the hidden module", later.OpenMode)
		}
		for _, module := range board.BigTasks {
			if module.ID == set.exerciseID {
				// A module with a planned moment is announced by its name, shut; one nobody planned is not at all.
				require.NotEqual(t, eventExerciseModel.OpenNotChosen, later.OpenMode, "the module nobody planned is named")
				require.Nil(t, module.Story, "mode %d: the legend of a shut module", later.OpenMode)
				require.Empty(t, module.Files, "mode %d: the files of a shut module", later.OpenMode)
			}
		}
		moderators, err := f.uc.ListModeratorsBoard(f.signedInFrom(ctx, f.ownerID), f.eventID)
		require.NoError(t, err)
		seen := 0
		for _, task := range moderators {
			if task.EventExerciseID == set.exerciseID {
				seen++
			}
		}
		require.LessOrEqual(t, seen, len(set.challenges))
		if later.OpenMode == eventExerciseModel.OpenNotChosen {
			require.Zero(t, seen, "the hidden team of the organisers gets no more than participants")
		}
	}
}
