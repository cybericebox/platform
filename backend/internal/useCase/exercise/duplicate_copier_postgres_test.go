package exercise_test

import (
	"context"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/exerciseRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/userRepo"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	userModel "github.com/cybericebox/platform/backend/internal/model/user"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
	exercise "github.com/cybericebox/platform/backend/internal/useCase/exercise"
)

type onEverything []rights.Right

func (o onEverything) Grants(context.Context, uuid.UUID) (rights.Grants, error) {
	return rights.Grants{All: []rights.Grant{{Rights: o}}}, nil
}

// A copy carries flags and, for who may change the original, its secrets. No ready role copies without both, so the two
// checks inside the copy are held by made-up holders.
func TestACopyGivesNoMoreThanTheCopierSees(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	user := userModel.NewIncompleteUser(uuid.Must(uuid.NewV7()), "copier@test.test", importJobT0)
	_, err := userRepo.New(db.Queries).Create(ctx, user)
	require.NoError(t, err)
	repo := exerciseRepo.New(db.Queries)
	source, err := exerciseModel.NewExercise("With a secret", "", nil, user.ID, importJobT0)
	require.NoError(t, err)
	source, err = repo.Create(ctx, source)
	require.NoError(t, err)
	secret := exerciseModel.Variant{Topology: exerciseModel.Topology{Devices: []exerciseModel.Device{{Name: "web", Bootstrap: exerciseModel.Bootstrap{
		Env: []exerciseModel.EnvVar{{Name: "KEY", Value: "kept", Secret: true}},
	}}}}}
	_, err = repo.ForceUpsertDraft(ctx, source.ID, uuid.Must(uuid.NewV7()), exerciseModel.ExerciseVersion{Variants: []exerciseModel.Variant{secret}}, importJobT0, uuid.NullUUID{})
	require.NoError(t, err)

	copier := func(held ...rights.Right) *exercise.ExerciseUseCase {
		return exercise.NewExerciseUseCase(exercise.Dependencies{Rights: rights.NewChecker(onEverything(held), rights.FactorsOff, nil), Repo: db.Queries, Media: newFakeMedia()})
	}
	actor := exercise.Actor{UserID: user.ID}

	withoutFlags := copier(rights.ModuleList, rights.ModuleOpenFull, rights.ModuleCreate)
	_, err = withoutFlags.DuplicateExercise(ctx, actor, source.ID, "copy without flags")
	require.ErrorIs(t, err, exerciseModel.ErrExerciseForbidden.Err(), "a copy would show the flags")

	cannotEdit := copier(rights.ModuleList, rights.ModuleOpenFull, rights.ModuleFlagsView, rights.ModuleCreate)
	view, err := cannotEdit.DuplicateExercise(ctx, actor, source.ID, "copy without secrets")
	require.NoError(t, err)
	draft, err := repo.GetDraft(ctx, view.ID)
	require.NoError(t, err)
	require.Empty(t, draft.Variants[0].Topology.Devices[0].Bootstrap.Env[0].Value, "who cannot edit the original gets no secret")
}
