package event_test

import (
	"context"
	"encoding/json"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	challengeAttemptModel "github.com/cybericebox/platform/backend/internal/model/challengeAttempt"
	eventChallengeModel "github.com/cybericebox/platform/backend/internal/model/eventChallenge"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// A choice task is answered by item ids: the participant never gets what is right, one wrong answer closes it by
// default, a partly right one earns a share but does not solve, and the organizers read the words.
func TestChoiceAnswersAreJudgedByTheTeamsKey(t *testing.T) {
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
	pin := func() {
		exec(`UPDATE team_challenges SET snapshot = $3, answer_key = $4, expected_flag = '' WHERE event_team_id = $1 AND event_challenge_id = $2`,
			f.blueID, f.staticChallenge, snapshot, key)
		exec(`UPDATE event_challenges SET task_type = $2, points = 0 WHERE id = $1`, f.staticChallenge, eventChallengeModel.TaskTypeMany)
	}
	pin()
	uc := event.NewEventUseCase(event.Dependencies{
		Repo: f.db.Queries, UoW: postgres.NewUnitOfWorker[event.IRepository](postgres.NewUoWFactory(f.db.Pool)),
		SignalPublishers: event.NewOutboxSignalPublisherFactory(time.Now),
	})
	submit := func(answer string, ids ...uuid.UUID) (event.SubmitChallengeResult, error) {
		return uc.SubmitChallenge(ctx, f.eventID, captain, f.staticChallenge, event.SubmitChallengeInput{
			Answer: answer, Choice: eventChallengeModel.Choice{Options: ids}, IdempotencyKey: uuid.Must(uuid.NewV7()), ReceivedAt: time.Now(),
		})
	}

	// Nothing the participant reads says what is right.
	views, err := uc.ListOwnChallenges(ctx, f.eventID, captain)
	require.NoError(t, err)
	raw, err := json.Marshal(views)
	require.NoError(t, err)
	require.Contains(t, string(raw), "ARP")
	require.NotContains(t, string(raw), "correct\":true")
	require.NotContains(t, string(raw), "answer_key")

	_, err = submit("ARP")
	require.ErrorIs(t, err, challengeAttemptModel.ErrAnswerInvalid.Err(), "typed instead of chosen")
	_, err = submit("", uuid.Must(uuid.NewV4()))
	require.ErrorIs(t, err, challengeAttemptModel.ErrAnswerInvalid.Err(), "an item of another question")

	result, err := submit("", right)
	require.NoError(t, err)
	require.False(t, result.Correct)
	result, err = submit("", right, wrong)
	require.NoError(t, err, "a task without a flag takes any number of answers")
	require.False(t, result.Correct)

	listed, err := uc.ListSolutionAttempts(ctx, event.ListSolutionAttemptsFilter{EventID: f.eventID})
	require.NoError(t, err)
	require.Len(t, listed.Items, 2)
	require.Equal(t, "ARP", listed.Items[1].Answer)
	sent := listed.Items[1]
	one, err := uc.SolutionAttemptAnswer(ctx, f.eventID, sent.ID, &sent.EventChallengeID)
	require.NoError(t, err)
	require.Equal(t, "ARP", one)
	// An attempt is found only in its own event and its own task.
	other := uuid.Must(uuid.NewV7())
	_, err = uc.SolutionAttemptAnswer(ctx, f.eventID, sent.ID, &other)
	require.ErrorIs(t, err, challengeAttemptModel.ErrAttemptNotFound.Err())
	_, err = uc.SolutionAttemptAnswer(ctx, other, sent.ID, &sent.EventChallengeID)
	require.ErrorIs(t, err, challengeAttemptModel.ErrAttemptNotFound.Err())

	// What was right is the team's key in words; another event finds nothing.
	rightAnswers, err := uc.SolutionAttemptRightAnswers(ctx, f.eventID, sent.ID)
	require.NoError(t, err)
	require.Equal(t, []string{"ARP; DNS"}, rightAnswers)
	_, err = uc.SolutionAttemptRightAnswers(ctx, other, sent.ID)
	require.ErrorIs(t, err, challengeAttemptModel.ErrAttemptNotFound.Err())

	_, err = uc.PreviewAcceptAnswer(ctx, event.QuestionCorrectionInput{EventID: f.eventID, EventChallengeID: f.staticChallenge, Answer: "FTP", Reason: "typo", By: captain})
	require.ErrorIs(t, err, eventChallengeModel.ErrCorrectionNotApplicable.Err(), "no other spelling for a choice")

	result, err = submit("", also, right)
	require.NoError(t, err)
	require.True(t, result.Correct)
}
