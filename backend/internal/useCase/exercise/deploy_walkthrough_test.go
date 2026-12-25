package exercise_test

import (
	"context"
	"encoding/json"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"
	"go.uber.org/mock/gomock"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	postgresMocks "github.com/cybericebox/platform/backend/internal/delivery/repository/postgres/mocks"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	exercise "github.com/cybericebox/platform/backend/internal/useCase/exercise"
)

// A walk through a variant with devices is a test without its laboratory: nothing is asked of the agent.
func TestDeployVariantWalkthroughNeedsNoLaboratory(t *testing.T) {
	q := postgresMocks.NewMockQuerier(gomock.NewController(t))
	q.EXPECT().ListModuleAuthors(gomock.Any(), gomock.Any()).Return(nil, nil).AnyTimes()
	variantID, versionID, owner, task := uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())
	variants, err := json.Marshal([]exerciseModel.Variant{{ID: variantID, Tasks: []exerciseModel.Task{{ID: task, Name: "Login", Check: exerciseModel.Check{Answer: &exerciseModel.AnswerCheck{Type: exerciseModel.AnswerTypeFlag, Values: []string{"ICE{x}"}}}}},
		Topology: exerciseModel.Topology{Devices: []exerciseModel.Device{{Name: "web", Type: exerciseModel.DeviceTypeNode}}}}})
	require.NoError(t, err)
	expectLiveModule(q)
	q.EXPECT().GetExerciseVersionByID(gomock.Any(), versionID).Return(postgres.ExerciseVersion{ID: versionID, Variants: variants}, nil)
	q.EXPECT().ListOwnedExerciseTestDeploys(gomock.Any(), gomock.Any()).Return(nil, nil).AnyTimes()
	var created postgres.CreateExerciseTestDeployParams
	expectStaticCreate(q, &created)
	uc := exercise.NewExerciseUseCase(exercise.Dependencies{Rights: everyRight(), Repo: q, Infra: nil})

	handle, err := uc.DeployVariantWalkthrough(context.Background(), owner, versionID, variantID, 0)

	require.NoError(t, err)
	require.True(t, handle.Static)
	require.Empty(t, created.GroupName)
	require.Len(t, handle.Flags, 1)
}
