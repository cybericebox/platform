package event_test

import (
	"context"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/rightsRepo"
	"github.com/cybericebox/platform/backend/internal/model/challengeAttempt"
	eventChallengeModel "github.com/cybericebox/platform/backend/internal/model/eventChallenge"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// The demonstration leaves the same traces as the answers of a team: wrong, wrong, right, under the event's limit of
// wrong answers and with the value of the event's task.
func TestDemonstrationAnswersLikeATeam(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := rights.WithChecker(context.Background(), rights.NewChecker(rightsRepo.New(f.db.Queries), rights.FactorsOff, nil))
	f.run(t, `UPDATE event_configs SET max_flag_attempts = 3 WHERE event_id = $1`, f.eventID)
	f.run(t, `UPDATE event_challenges SET points = 250 WHERE id = $1`, f.staticChallenge)
	hint := uuid.Must(uuid.NewV7())
	f.run(t, `UPDATE event_challenges SET hints_enabled = true, hints = jsonb_build_array(jsonb_build_object('id', $2::text, 'text', 'look here', 'level', 'nudge')),
		hint_costs = jsonb_build_object($2::text, 50) WHERE id = $1`, f.staticChallenge, hint.String())
	f.run(t, `UPDATE exercise_versions SET variants = jsonb_set(variants, '{0,tasks,0,hints}', jsonb_build_array(jsonb_build_object('id', $2::text, 'text', 'look here', 'level', 'nudge')))
		WHERE id = (SELECT s.exercise_version_id FROM event_challenges c JOIN event_exercises s ON s.id = c.event_exercise_id WHERE c.id = $1)`, f.staticChallenge, hint.String())
	var version, variant, task uuid.UUID
	require.NoError(t, f.db.Pool.QueryRow(context.Background(), `SELECT s.exercise_version_id, (v.variants->0->>'id')::uuid, c.task_id
		FROM event_challenges c JOIN event_exercises s ON s.id = c.event_exercise_id JOIN exercise_versions v ON v.id = s.exercise_version_id
		WHERE c.id = $1`, f.staticChallenge).Scan(&version, &variant, &task))
	settings, err := f.uc.PutPreviewSettings(ctx, f.eventID, f.ownerID, event.PreviewSettingsInput{Selections: []event.PreviewSelection{{ExerciseVersionID: version, VariantID: variant}}})
	require.NoError(t, err)
	selection := settings.Selections[0].ID

	seen := func() event.PreviewChallenge {
		t.Helper()
		board, err := f.uc.PreviewBoard(ctx, f.eventID, f.ownerID)
		require.NoError(t, err)
		require.Len(t, board.Challenges, 1)
		return board.Challenges[0]
	}
	send := func(answer string) (event.PreviewSubmitResult, error) {
		return f.uc.SubmitPreviewFlag(ctx, f.eventID, f.ownerID, selection, task, answer, eventChallengeModel.Choice{})
	}
	before := seen()
	require.EqualValues(t, 250, before.Points)
	require.EqualValues(t, 3, *before.AttemptsLeft)
	require.Nil(t, before.LastAnswer)

	for i := 1; i <= 2; i++ {
		result, err := send("ICE{wrong}")
		require.NoError(t, err)
		require.False(t, result.Correct)
		require.Equal(t, "ICE{wrong}", result.LastAnswer.Answer)
		view := seen()
		require.EqualValues(t, i, *view.AttemptsUsed)
		require.EqualValues(t, 3-i, *view.AttemptsLeft)
		require.False(t, view.LastAnswer.Correct)
	}
	require.Len(t, seen().Hints, 1)
	require.EqualValues(t, 50, seen().Hints[0].Cost)
	require.Nil(t, seen().Hints[0].Content)
	opened, err := f.uc.UnlockPreviewHint(ctx, f.eventID, f.ownerID, selection, task, hint, nil)
	require.NoError(t, err)
	require.Equal(t, "look here", *opened.Content)
	require.EqualValues(t, 50, seen().HintCostTotal)

	result, err := send("ICE{x}")
	require.NoError(t, err)
	require.True(t, result.Correct && result.FirstSolve)
	view := seen()
	require.NotNil(t, view.SolvedAt)
	require.EqualValues(t, 200, *view.AwardedPoints)
	require.EqualValues(t, 50, *view.HintPenalty)
	require.EqualValues(t, 1, *view.SolveCount)
	require.True(t, view.LastAnswer.Correct)
	require.Nil(t, view.AttemptsLeft, "a solved task shows no limit")

	// A restart wipes everything; the limit then refuses as a team is refused.
	require.NoError(t, f.uc.EndPreviewRuns(ctx, f.eventID, f.ownerID))
	require.Nil(t, seen().LastAnswer)
	for range 3 {
		_, err = send("ICE{wrong}")
		require.NoError(t, err)
	}
	_, err = send("ICE{x}")
	require.ErrorIs(t, err, challengeAttempt.ErrAttemptLimitReached.Err())
}
