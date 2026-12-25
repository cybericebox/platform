package event_test

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventChallengeRepo"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
)

// The public read of the big tasks knows which of them belong to a part for chosen teams (the rule that keeps them off a public
// screen while the part is not over reads it); the board of a team outside the part does not list the task either.
func TestPartsVisibility_PublicQuestionsKnowTheChosenPart(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	stage := uuid.Must(uuid.NewV7())
	now := time.Now()
	_, err := f.db.Pool.Exec(ctx, `INSERT INTO event_stages(id,event_id,name,opens_at,closes_at,created_at,updated_at,participants_mode) VALUES($1,$2,'Final',$3,$4,$5,$5,1)`,
		stage, f.eventID, now.Add(-time.Minute), now.Add(time.Hour), now)
	require.NoError(t, err)
	_, err = f.db.Pool.Exec(ctx, `UPDATE event_exercises SET stage_id = $2 WHERE id = (SELECT event_exercise_id FROM event_challenges WHERE id = $1)`, f.staticChallenge, stage)
	require.NoError(t, err)
	_, err = f.db.Pool.Exec(ctx, `INSERT INTO event_stage_teams(stage_id,event_id,team_id,added_at) VALUES($1,$2,$3,now())`, stage, f.eventID, f.redID)
	require.NoError(t, err)

	require.Empty(t, f.board(t).BigTasks, "the board of a team outside the part does not list its big task")
	questions, err := eventChallengeRepo.New(f.db.Queries).BigTaskQuestions(ctx, f.eventID)
	require.NoError(t, err)
	var task uuid.UUID
	require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT event_exercise_id FROM event_challenges WHERE id = $1`, f.staticChallenge).Scan(&task))
	seen := 0
	for _, question := range questions {
		if question.TaskID != task {
			continue
		}
		seen++
		require.True(t, question.StageChosen)
		require.Equal(t, eventModel.StagePhaseOpen, question.Stage)
	}
	require.NotZero(t, seen)
	// when the part is over the public rule is the ordinary one again
	_, err = f.db.Pool.Exec(ctx, `UPDATE event_stages SET opens_at = $2, closes_at = $3 WHERE id = $1`, stage, now.Add(-2*time.Hour), now.Add(-time.Hour))
	require.NoError(t, err)
	questions, err = eventChallengeRepo.New(f.db.Queries).BigTaskQuestions(ctx, f.eventID)
	require.NoError(t, err)
	for _, question := range questions {
		if question.TaskID == task {
			require.Equal(t, eventModel.StagePhaseClosed, question.Stage)
		}
	}
}
