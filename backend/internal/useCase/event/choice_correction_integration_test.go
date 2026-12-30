package event_test

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	eventChallengeModel "github.com/cybericebox/platform/backend/internal/model/eventChallenge"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// A correction accepts one more set of options beside the key: earlier and later answers with it get full credit, what
// was right stays right, and undoing it takes back exactly what it gave.
func TestCorrectionAcceptsAnotherSetOfOptions(t *testing.T) {
	f := newStandFixture(t)
	ctx := context.Background()
	exec := func(query string, args ...any) {
		t.Helper()
		_, err := f.db.Pool.Exec(ctx, query, args...)
		require.NoError(t, err)
	}
	var captain uuid.UUID
	require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT captain_id FROM event_teams WHERE id = $1`, f.blueID).Scan(&captain))
	exec(`INSERT INTO event_participants (event_id, user_id, status, team_id, created_at) VALUES ($1, $2, 2, $3, now())`, f.eventID, captain, f.blueID)
	f.pass(t)
	f.shiftLifecycle(t, -time.Minute, time.Hour)

	right, also, wrong := uuid.Must(uuid.NewV4()), uuid.Must(uuid.NewV4()), uuid.Must(uuid.NewV4())
	task := exerciseModel.Task{Name: "Pick", Difficulty: exerciseModel.DifficultyEasy, Check: exerciseModel.Check{Answer: &exerciseModel.AnswerCheck{
		Type: exerciseModel.AnswerTypeMany, Options: []exerciseModel.AnswerOption{{ID: right, Text: "ARP", Correct: true}, {ID: also, Text: "DNS", Correct: true}, {ID: wrong, Text: "FTP"}},
	}}}
	snapshot, err := eventChallengeModel.SnapshotForTask(task)
	require.NoError(t, err)
	key, err := eventChallengeModel.AnswerKeyFor(task)
	require.NoError(t, err)
	exec(`UPDATE team_challenges SET snapshot = $3, answer_key = $4, expected_flag = '' WHERE event_team_id = $1 AND event_challenge_id = $2`,
		f.blueID, f.staticChallenge, snapshot, key)
	exec(`UPDATE team_challenges SET snapshot = $2, answer_key = $3, expected_flag = '' WHERE event_challenge_id = $1 AND event_team_id <> $4`,
		f.staticChallenge, snapshot, key, f.blueID)
	exec(`UPDATE event_challenges SET task_type = $2, points = 0, snapshot = $3 WHERE id = $1`, f.staticChallenge, eventChallengeModel.TaskTypeMany, snapshot)
	var variant int32
	require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT variant_index FROM team_challenges WHERE event_team_id = $1 AND event_challenge_id = $2`, f.blueID, f.staticChallenge).Scan(&variant))
	uc := event.NewEventUseCase(event.Dependencies{
		Repo: f.db.Queries, UoW: postgres.NewUnitOfWorker[event.IRepository](postgres.NewUoWFactory(f.db.Pool)),
		SignalPublishers: event.NewOutboxSignalPublisherFactory(time.Now),
	})
	submit := func(ids ...uuid.UUID) bool {
		t.Helper()
		result, err := uc.SubmitChallenge(ctx, f.eventID, captain, f.staticChallenge, event.SubmitChallengeInput{
			Choice: eventChallengeModel.Choice{Options: ids}, IdempotencyKey: uuid.Must(uuid.NewV7()), ReceivedAt: time.Now(),
		})
		require.NoError(t, err)
		return result.Correct
	}
	solves := func() (count int) {
		t.Helper()
		require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT count(*) FROM team_challenge_solves s JOIN team_challenges tc ON tc.id = s.team_challenge_id WHERE tc.event_team_id = $1`, f.blueID).Scan(&count))
		return count
	}
	input := func(v int32, ids ...uuid.UUID) event.QuestionCorrectionInput {
		return event.QuestionCorrectionInput{EventID: f.eventID, EventChallengeID: f.staticChallenge, Variant: &v,
			Choice: eventChallengeModel.Choice{Options: ids}, Reason: "two readings", By: captain}
	}

	require.False(t, submit(wrong, right))

	_, err = uc.PreviewAcceptAnswer(ctx, input(variant, also, right))
	require.ErrorIs(t, err, eventChallengeModel.ErrCorrectionNotApplicable.Err(), "the key holds it right already")
	_, err = uc.PreviewAcceptAnswer(ctx, input(variant+7, right))
	require.ErrorIs(t, err, eventChallengeModel.ErrCorrectionAnswerInvalid.Err(), "no such variant")
	_, err = uc.PreviewAcceptAnswer(ctx, input(variant, uuid.Must(uuid.NewV4())))
	require.ErrorIs(t, err, eventChallengeModel.ErrCorrectionAnswerInvalid.Err(), "an item of another question")

	preview, err := uc.PreviewAcceptAnswer(ctx, input(variant, right, wrong))
	require.NoError(t, err)
	require.Equal(t, 1, preview.AttemptsJudged)
	require.Equal(t, 1, preview.TeamsNewlySolved)
	require.Zero(t, solves(), "a preview changes nothing")

	in := input(variant, wrong, right)
	in.Fingerprint = preview.Fingerprint
	done, err := uc.AcceptAnswer(ctx, in)
	require.NoError(t, err)
	require.Equal(t, 1, solves())

	in = input(variant, right, wrong)
	_, err = uc.PreviewAcceptAnswer(ctx, in)
	require.ErrorIs(t, err, eventChallengeModel.ErrCorrectionNotApplicable.Err(), "accepted already")

	choices, err := uc.ListQuestionChoices(ctx, f.eventID, f.staticChallenge)
	require.NoError(t, err)
	require.Len(t, choices.Variants, 1)
	require.Len(t, choices.Variants[0].Key.Options, 2)
	require.Len(t, choices.Variants[0].Accepted, 1)

	// The right answer of an attempt carries the accepted set of the team's variant beside the key.
	listed, err := uc.ListSolutionAttempts(ctx, event.ListSolutionAttemptsFilter{EventID: f.eventID})
	require.NoError(t, err)
	attemptID := listed.Items[0].ID
	rightAnswers, err := uc.SolutionAttemptRightAnswers(ctx, f.eventID, attemptID)
	require.NoError(t, err)
	require.Len(t, rightAnswers, 2)
	require.Equal(t, "ARP; DNS", rightAnswers[0])
	require.Contains(t, rightAnswers[1], "FTP")

	undo := event.QuestionCorrectionInput{EventID: f.eventID, Reason: "no", By: captain}
	undoPreview, err := uc.PreviewUndoCorrection(ctx, undo, done.ID)
	require.NoError(t, err)
	undo.Fingerprint = undoPreview.Fingerprint
	_, err = uc.UndoCorrection(ctx, undo, done.ID)
	require.NoError(t, err)
	require.Zero(t, solves())

	// An answer sent while the correction stands is accepted at once.
	in = input(variant, right, wrong)
	preview, err = uc.PreviewAcceptAnswer(ctx, in)
	require.NoError(t, err)
	in.Fingerprint = preview.Fingerprint
	_, err = uc.AcceptAnswer(ctx, in)
	require.NoError(t, err)
	exec(`DELETE FROM team_challenge_solves`)
	require.True(t, submit(right, wrong))
}
