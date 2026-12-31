package exercise_test

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5"
	"go.uber.org/mock/gomock"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	postgresMocks "github.com/cybericebox/platform/backend/internal/delivery/repository/postgres/mocks"
	challengeAttempt "github.com/cybericebox/platform/backend/internal/model/challengeAttempt"
	eventChallengeModel "github.com/cybericebox/platform/backend/internal/model/eventChallenge"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	"github.com/cybericebox/platform/backend/internal/useCase/exercise"
)

// The last answer put in is kept with the run, right or wrong, in one write; the database keeps a right one over a later
// wrong one (see RecordExerciseTestDeployAnswer).
func TestCheckTestAnswer_KeepsTheOwnersLastAnswer(t *testing.T) {
	userID, deployID, taskID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	flags := []byte(`[{"task_id":"` + taskID.String() + `","name":"Login","flag":"ICE{ok}"}]`)
	ctrl := gomock.NewController(t)
	q := postgresMocks.NewMockQuerier(ctrl)
	q.EXPECT().ListModuleAuthors(gomock.Any(), gomock.Any()).Return(nil, nil).AnyTimes()
	q.EXPECT().GetOwnedExerciseTestDeploy(gomock.Any(), gomock.Any()).
		Return(postgres.ExerciseTestDeployment{ID: deployID, CreatedBy: userID, Flags: flags, Solved: []byte(`[]`), ExpiresAt: time.Now().Add(time.Hour)}, nil).AnyTimes()
	var written []postgres.RecordExerciseTestDeployAnswerParams
	q.EXPECT().RecordExerciseTestDeployAnswer(gomock.Any(), gomock.Any()).DoAndReturn(func(_ context.Context, p postgres.RecordExerciseTestDeployAnswerParams) (int64, error) {
		written = append(written, p)
		return 1, nil
	}).Times(2)
	uc := exercise.NewExerciseUseCase(exercise.Dependencies{Rights: everyRight(), Repo: q})
	for _, answer := range []struct {
		value string
		right bool
	}{{"ICE{no}", false}, {"ICE{ok}", true}} {
		got, err := uc.CheckTestAnswer(context.Background(), userID, deployID, taskID, answer.value, eventChallengeModel.Choice{})
		if err != nil || got != answer.right {
			t.Fatalf("%s: got %v err %v", answer.value, got, err)
		}
		last := written[len(written)-1]
		var kept exerciseModel.TestAnswer
		if err = json.Unmarshal(last.Answer, &kept); err != nil || kept.Value != answer.value || kept.Correct != answer.right ||
			last.Correct != answer.right || last.TaskID != taskID.String() || last.CreatedBy != userID {
			t.Fatalf("kept %s (%+v) err %v", last.Answer, last, err)
		}
	}
	// Longer than an answer of its kind may be: refused and not kept.
	_, err := uc.CheckTestAnswer(context.Background(), userID, deployID, taskID, strings.Repeat("a", challengeAttempt.MaxAnswerBytes+1), eventChallengeModel.Choice{})
	if err == nil {
		t.Fatal("an over-long answer was accepted")
	}
}

// The answers come with the status of the run, which only its owner can read: the row is looked up by owner, so another
// author or an administrator gets no run at all.
func TestDeployTestStatus_ReturnsTheAnswersToTheOwnerOnly(t *testing.T) {
	owner, other, deployID, taskID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	ctrl := gomock.NewController(t)
	q := postgresMocks.NewMockQuerier(ctrl)
	q.EXPECT().ListModuleAuthors(gomock.Any(), gomock.Any()).Return(nil, nil).AnyTimes()
	row := postgres.ExerciseTestDeployment{ID: deployID, CreatedBy: owner, ExpiresAt: time.Now().Add(time.Hour),
		Answers: []byte(`{"` + taskID.String() + `":{"value":"ICE{mine}","correct":false}}`)}
	q.EXPECT().GetOwnedExerciseTestDeploy(gomock.Any(), gomock.Any()).DoAndReturn(func(_ context.Context, p postgres.GetOwnedExerciseTestDeployParams) (postgres.ExerciseTestDeployment, error) {
		if p.CreatedBy != owner {
			return postgres.ExerciseTestDeployment{}, pgx.ErrNoRows
		}
		return row, nil
	}).AnyTimes()
	uc := exercise.NewExerciseUseCase(exercise.Dependencies{Rights: everyRight(), Repo: q})
	status, err := uc.DeployTestStatus(context.Background(), owner, deployID)
	if err != nil || len(status.Answers) != 1 || status.Answers[0].TaskID != taskID || status.Answers[0].Value != "ICE{mine}" {
		t.Fatalf("owner: %+v %v", status.Answers, err)
	}
	status, err = uc.DeployTestStatus(context.Background(), other, deployID)
	if err == nil || len(status.Answers) != 0 {
		t.Fatalf("another user: %+v %v", status.Answers, err)
	}
	if _, err = uc.CheckTestAnswer(context.Background(), other, deployID, taskID, "ICE{x}", eventChallengeModel.Choice{}); err == nil {
		t.Fatal("another user checked an answer in the run")
	}
}
