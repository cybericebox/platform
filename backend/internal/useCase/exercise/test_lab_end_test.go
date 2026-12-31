package exercise_test

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/jackc/pgx/v5/pgtype"
	"go.uber.org/mock/gomock"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	postgresMocks "github.com/cybericebox/platform/backend/internal/delivery/repository/postgres/mocks"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	"github.com/cybericebox/platform/backend/internal/useCase/exercise"
)

// Ending a lab that waits for a node is final: the job of its lease, running right after, must not give the lab
// its length anew.
func TestEndOfAWaitingLabIsFinal(t *testing.T) {
	q := postgresMocks.NewMockQuerier(gomock.NewController(t))
	q.EXPECT().ListModuleAuthors(gomock.Any(), gomock.Any()).Return(nil, nil).AnyTimes()
	owner, id := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	now := time.Date(2026, 10, 19, 12, 0, 0, 0, time.UTC)
	row := postgres.ExerciseTestDeployment{ID: id, CreatedBy: owner, GroupName: "tu-1", LabName: "l-1", CreatedAt: now.Add(-time.Minute),
		ExpiresAt: now.Add(29 * time.Minute), RunSeconds: pgtype.Int4{Int32: 1800, Valid: true}}
	q.EXPECT().GetOwnedExerciseTestDeploy(gomock.Any(), gomock.Any()).DoAndReturn(
		func(context.Context, postgres.GetOwnedExerciseTestDeployParams) (postgres.ExerciseTestDeployment, error) {
			return row, nil
		}).AnyTimes()
	q.EXPECT().ListOwnedExerciseTestDeploys(gomock.Any(), owner).Return(nil, nil).AnyTimes()
	// Only the end itself moves the lease (to now).
	q.EXPECT().ExtendOwnedExerciseTestDeploy(gomock.Any(), gomock.Any()).DoAndReturn(
		func(_ context.Context, arg postgres.ExtendOwnedExerciseTestDeployParams) (postgres.ExerciseTestDeployment, error) {
			row.ExpiresAt, row.EndingAt = arg.ExpiresAt, pgtype.Timestamptz{}
			return row, nil
		}).Times(1)
	q.EXPECT().SetExerciseTestDeployEndingAt(gomock.Any(), gomock.Any()).DoAndReturn(
		func(_ context.Context, arg postgres.SetExerciseTestDeployEndingAtParams) (int64, error) {
			row.EndingAt = arg.EndingAt
			return 1, nil
		}).Times(1)
	infra := &presenceInfra{fakeInfra: &fakeInfra{status: exerciseModel.LabDeployStatus{Phase: exerciseModel.DeployPhaseQueued}}, groupExists: true, labExists: true}
	uc := exercise.NewExerciseUseCase(exercise.Dependencies{Rights: everyRight(), Repo: q, Infra: infra})
	uc.SetClock(func() time.Time { return now })

	if err := uc.DestroyDeployTest(context.Background(), owner, id); err != nil {
		t.Fatal(err)
	}
	now = now.Add(time.Second)
	if err := uc.EndExpiredTestDeploy(context.Background(), owner, id); err != nil {
		t.Fatal(err)
	}
	if err := uc.TestRunEnding(context.Background(), owner, id, now); err != nil {
		t.Fatal(err)
	}
	if row.ExpiresAt.After(now) {
		t.Fatalf("the ended lab got a new lease until %v", row.ExpiresAt)
	}
}
