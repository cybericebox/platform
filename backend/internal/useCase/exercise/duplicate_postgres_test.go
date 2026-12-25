package exercise_test

import (
	"context"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/exerciseRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/userRepo"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	userModel "github.com/cybericebox/platform/backend/internal/model/user"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
	exercise "github.com/cybericebox/platform/backend/internal/useCase/exercise"
)

func TestDuplicateExerciseMakesAClosedDraft(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	user := userModel.NewIncompleteUser(uuid.Must(uuid.NewV7()), "duplicate@test.test", importJobT0)
	_, err := userRepo.New(db.Queries).Create(ctx, user)
	require.NoError(t, err)
	testhelpers.GiveRole(t, db, user.ID, "super_admin")
	repo := exerciseRepo.New(db.Queries)
	source, err := exerciseModel.NewExercise("Incident day", "card text", []string{"web"}, user.ID, importJobT0)
	require.NoError(t, err)
	source, err = repo.Create(ctx, source)
	require.NoError(t, err)
	secret := exerciseModel.Variant{Topology: exerciseModel.Topology{Devices: []exerciseModel.Device{{Name: "web", Bootstrap: exerciseModel.Bootstrap{
		Env: []exerciseModel.EnvVar{{Name: "KEY", Value: "kept", Secret: true}},
	}}}}}
	_, err = repo.ForceUpsertDraft(ctx, source.ID, uuid.Must(uuid.NewV7()), exerciseModel.ExerciseVersion{AdminNote: "note", Variants: []exerciseModel.Variant{secret}}, importJobT0, uuid.NullUUID{})
	require.NoError(t, err)

	uc := exercise.NewExerciseUseCase(exercise.Dependencies{Rights: everyRight(), Repo: db.Queries, Media: newFakeMedia()})
	actor := exercise.Actor{UserID: user.ID}
	for i, want := range []string{"Incident day (copy)", "Incident day (copy) 2"} {
		view, err := uc.DuplicateExercise(ctx, actor, source.ID, "Incident day (copy)")
		require.NoError(t, err)
		require.Equal(t, want, view.Name, "copy %d", i+1)
		created, err := repo.GetByID(ctx, view.ID)
		require.NoError(t, err)
		require.Equal(t, exerciseModel.AccessNone, created.AccessLevel)
		require.False(t, created.PublishedVersionID.Valid)
		requireOneOwner(t, db, view.ID, user.ID)
		draft, err := repo.GetDraft(ctx, view.ID)
		require.NoError(t, err)
		require.Equal(t, "note", draft.AdminNote)
		require.Equal(t, "kept", draft.Variants[0].Topology.Devices[0].Bootstrap.Env[0].Value, "the one who may write the original keeps its secrets")
	}

	reader := exercise.NewExerciseUseCase(exercise.Dependencies{Rights: onlyViews(), Repo: db.Queries, Media: newFakeMedia()})
	_, err = reader.DuplicateExercise(ctx, actor, source.ID, "x copy")
	require.ErrorIs(t, err, exerciseModel.ErrExerciseForbidden.Err(), "reading is not enough to create")
}
