package exercise_test

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/exerciseRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/userRepo"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	userModel "github.com/cybericebox/platform/backend/internal/model/user"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
	exercise "github.com/cybericebox/platform/backend/internal/useCase/exercise"
)

// The catalog copy of an approved proposal belongs to the author of the module it was made from, and to nobody else.
func TestApprovedProposalIsOwnedByTheAuthorOfItsSource(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	person := func(email string) uuid.UUID {
		user := userModel.NewIncompleteUser(uuid.Must(uuid.NewV7()), email, importJobT0)
		_, err := userRepo.New(db.Queries).Create(ctx, user)
		require.NoError(t, err)
		testhelpers.GiveRole(t, db, user.ID, "super_admin")
		return user.ID
	}
	author, approver := person("proposer@test.test"), person("approver@test.test")
	event, err := eventModel.NewEvent("proposal", "Proposal", importJobT0, importJobT0.Add(24*time.Hour), author, importJobT0)
	require.NoError(t, err)
	event, err = eventRepo.New(db.Queries).Create(ctx, event)
	require.NoError(t, err)
	repo := exerciseRepo.New(db.Queries)
	source, err := exerciseModel.NewEventExercise("Proposed", "", nil, event.ID, author, importJobT0)
	require.NoError(t, err)
	source, err = repo.Create(ctx, source)
	require.NoError(t, err)
	_, err = repo.ForceUpsertDraft(ctx, source.ID, uuid.Must(uuid.NewV7()), exerciseModel.ExerciseVersion{Variants: []exerciseModel.Variant{{}}}, importJobT0, uuid.NullUUID{})
	require.NoError(t, err)
	_, err = repo.Publish(ctx, source.ID, importJobT0)
	require.NoError(t, err)

	uc := exercise.NewExerciseUseCase(exercise.Dependencies{Rights: everyRight(), Repo: db.Queries, Media: newFakeMedia()})
	proposal, err := uc.ProposeExercise(ctx, exercise.Actor{UserID: author}, source.ID, "")
	require.NoError(t, err)
	decided, err := uc.ApproveProposal(ctx, exercise.Actor{UserID: approver}, proposal.ID, exercise.ApproveProposalInput{})
	require.NoError(t, err)
	require.NotNil(t, decided.CatalogExerciseID)
	requireOneOwner(t, db, *decided.CatalogExerciseID, author)
}

// requireOneOwner: the module has exactly one row of ownership, of the given person.
func requireOneOwner(t *testing.T, db *testhelpers.TestDB, module, owner uuid.UUID) {
	t.Helper()
	var owners []uuid.UUID
	require.NoError(t, db.Pool.QueryRow(context.Background(), `SELECT COALESCE(array_agg(subject_id), '{}') FROM module_access_grants WHERE exercise_id = $1 AND role_key = 'module_owner'`, module).Scan(&owners))
	require.Equal(t, []uuid.UUID{owner}, owners)
}
