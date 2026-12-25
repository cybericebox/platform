package exercise_test

import (
	"context"
	"encoding/json"
	"errors"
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

// expectLiveModule answers the module read of a test start: a module that is not archived.
func expectLiveModule(q *postgresMocks.MockQuerier) {
	q.EXPECT().GetExerciseByID(gomock.Any(), gomock.Any()).Return(postgres.Exercise{}, nil).AnyTimes()
}

// No new test of an archived module starts, with a laboratory, without one or as a walkthrough: nothing is stored and
// the agent is not asked.
func TestDeployVariantTest_ArchivedModuleIsRefused(t *testing.T) {
	ownerID, exerciseID, versionID, variantID := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	lab := exerciseModel.Topology{Devices: []exerciseModel.Device{{ID: uuid.Must(uuid.NewV7()), Name: "web", Type: exerciseModel.DeviceTypeContainer, Image: "nginx"}}}
	type start func(*exercise.ExerciseUseCase) (exerciseModel.DeployHandle, error)
	test := func(uc *exercise.ExerciseUseCase) (exerciseModel.DeployHandle, error) {
		return uc.DeployVariantTest(context.Background(), ownerID, versionID, variantID, 0)
	}
	walkthrough := func(uc *exercise.ExerciseUseCase) (exerciseModel.DeployHandle, error) {
		return uc.DeployVariantWalkthrough(context.Background(), ownerID, versionID, variantID, 0)
	}
	for name, tc := range map[string]struct {
		topology exerciseModel.Topology
		start    start
	}{
		"with a laboratory":    {lab, test},
		"without a laboratory": {exerciseModel.Topology{}, test},
		"walkthrough":          {lab, walkthrough},
	} {
		t.Run(name, func(t *testing.T) {
			variants, err := json.Marshal([]exerciseModel.Variant{{ID: variantID, Topology: tc.topology}})
			if err != nil {
				t.Fatal(err)
			}
			archivedAt := time.Date(2026, 10, 1, 0, 0, 0, 0, time.UTC)
			q := postgresMocks.NewMockQuerier(gomock.NewController(t))
			q.EXPECT().ListModuleAuthors(gomock.Any(), gomock.Any()).Return(nil, nil).AnyTimes()
			q.EXPECT().GetExerciseVersionByID(gomock.Any(), versionID).Return(postgres.ExerciseVersion{ID: versionID, ExerciseID: exerciseID, Variants: variants}, nil)
			q.EXPECT().GetExerciseByID(gomock.Any(), exerciseID).Return(postgres.Exercise{ID: exerciseID, ArchivedAt: pgtype.Timestamptz{Time: archivedAt, Valid: true}}, nil)
			infra := &fakeInfra{}
			uc := exercise.NewExerciseUseCase(exercise.Dependencies{Rights: everyRight(), Repo: q, Infra: infra})

			_, err = tc.start(uc)

			if !errors.Is(err, exerciseModel.ErrExerciseArchived.Err()) {
				t.Fatalf("want ErrExerciseArchived, got %v", err)
			}
			if infra.deployCalls != 0 || infra.ensured != 0 {
				t.Fatalf("the agent must not be touched: %+v", infra)
			}
		})
	}
}
