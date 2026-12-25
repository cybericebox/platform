package exercise_test

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/exerciseRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/rightsRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/testDeployRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/userRepo"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	userModel "github.com/cybericebox/platform/backend/internal/model/user"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
	exercise "github.com/cybericebox/platform/backend/internal/useCase/exercise"
)

type testRunFixture struct {
	db    *testhelpers.TestDB
	repo  *exerciseRepo.Repository
	runs  *testDeployRepo.Repository
	uc    *exercise.ExerciseUseCase
	owner uuid.UUID
	id    uuid.UUID
	draft uuid.UUID
}

func newTestRunFixture(t *testing.T, worker func(postgres.IUnitOfWorker[exercise.CatalogRepository]) postgres.IUnitOfWorker[exercise.CatalogRepository]) testRunFixture {
	t.Helper()
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	user := userModel.NewIncompleteUser(uuid.Must(uuid.NewV7()), "runs@test.test", importJobT0)
	_, err := userRepo.New(db.Queries).Create(ctx, user)
	require.NoError(t, err)
	testhelpers.GiveRole(t, db, user.ID, "super_admin")
	repo := exerciseRepo.New(db.Queries)
	module, err := exerciseModel.NewExercise("Test runs", "card text", nil, user.ID, importJobT0)
	require.NoError(t, err)
	module, err = repo.Create(ctx, module)
	require.NoError(t, err)
	draft := uuid.Must(uuid.NewV7())
	_, err = repo.ForceUpsertDraft(ctx, module.ID, draft, exerciseModel.ExerciseVersion{}, importJobT0, uuid.NullUUID{})
	require.NoError(t, err)
	var units postgres.IUnitOfWorker[exercise.CatalogRepository] = postgres.NewUnitOfWorker[exercise.CatalogRepository](postgres.NewUoWFactory(db.Pool))
	if worker != nil {
		units = worker(units)
	}
	uc := exercise.NewExerciseUseCase(exercise.Dependencies{Rights: rights.NewChecker(rightsRepo.New(db.Queries), rights.FactorsOff, nil), Repo: db.Queries, Media: newFakeMedia(), CatalogUoW: units})
	return testRunFixture{db: db, repo: repo, runs: testDeployRepo.New(db.Queries), uc: uc, owner: user.ID, id: module.ID, draft: draft}
}

// discard drops the draft with its current revision.
func (f testRunFixture) discard(t *testing.T) error {
	t.Helper()
	draft, err := f.repo.GetDraftRevision(context.Background(), f.id)
	require.NoError(t, err)
	return f.uc.DiscardDraft(context.Background(), f.id, exerciseModel.FormatRevision(draft.UpdatedAt))
}

// run stores a test run of the draft; lab = it holds a laboratory.
func (f testRunFixture) run(t *testing.T, lab bool) uuid.UUID {
	t.Helper()
	id := uuid.Must(uuid.NewV7())
	v := exerciseModel.NewStaticTestDeploy(id, f.draft, uuid.Must(uuid.NewV7()), f.owner, nil, time.Now(), time.Hour)
	if lab {
		v.GroupName, v.LabName = "tu-"+f.owner.String(), "test-"+id.String()
	}
	_, err := f.runs.Create(context.Background(), v)
	require.NoError(t, err)
	return id
}

func (f testRunFixture) hasRun(id uuid.UUID) bool {
	_, err := f.runs.GetOwned(context.Background(), id, f.owner)
	return err == nil
}

func TestDeleteExercise_LablessTestRunsGoWithTheModule(t *testing.T) {
	f := newTestRunFixture(t, nil)
	run := f.run(t, false)

	require.NoError(t, f.uc.DeleteExercise(context.Background(), f.id))

	require.False(t, f.hasRun(run))
	_, err := f.repo.GetByID(context.Background(), f.id)
	require.Error(t, err)
}

func TestDeleteExercise_ATestLabRefusesAndKeepsEverything(t *testing.T) {
	f := newTestRunFixture(t, nil)
	static, lab := f.run(t, false), f.run(t, true)

	err := f.uc.DeleteExercise(context.Background(), f.id)

	require.ErrorIs(t, err, exerciseModel.ErrExerciseTestLabRunning.Err())
	require.True(t, f.hasRun(static), "one transaction: the labless run stays when the delete is refused")
	require.True(t, f.hasRun(lab))
	_, err = f.repo.GetByID(context.Background(), f.id)
	require.NoError(t, err)
}

func TestDiscardDraft_LablessTestRunsGoWithTheDraft(t *testing.T) {
	f := newTestRunFixture(t, nil)
	run := f.run(t, false)

	require.NoError(t, f.discard(t))

	require.False(t, f.hasRun(run))
}

func TestDiscardDraft_ATestLabRefuses(t *testing.T) {
	f := newTestRunFixture(t, nil)
	static, lab := f.run(t, false), f.run(t, true)

	err := f.discard(t)

	require.ErrorIs(t, err, exerciseModel.ErrExerciseTestLabRunning.Err())
	require.True(t, f.hasRun(static))
	require.True(t, f.hasRun(lab))
}

// lateRunWorker starts a test run right after the check found none.
type lateRunWorker struct {
	base  postgres.IUnitOfWorker[exercise.CatalogRepository]
	start func()
}

type lateRunRepository struct {
	exercise.CatalogRepository
	start func()
}

func (w lateRunWorker) UnitOfWork(ctx context.Context) (context.Context, exercise.CatalogRepository, postgres.UoW, error) {
	ctx, repo, unit, err := w.base.UnitOfWork(ctx)
	return ctx, lateRunRepository{repo, w.start}, unit, err
}

func (r lateRunRepository) CountExerciseTestLabs(ctx context.Context, arg postgres.CountExerciseTestLabsParams) (int64, error) {
	n, err := r.CatalogRepository.CountExerciseTestLabs(ctx, arg)
	r.start()
	return n, err
}

func TestARunStartedDuringTheRemovalIsRefused(t *testing.T) {
	for name, remove := range map[string]func(*testing.T, testRunFixture) error{
		"delete":  func(_ *testing.T, f testRunFixture) error { return f.uc.DeleteExercise(context.Background(), f.id) },
		"discard": func(t *testing.T, f testRunFixture) error { return f.discard(t) },
	} {
		t.Run(name, func(t *testing.T) {
			var f testRunFixture
			var run uuid.UUID
			f = newTestRunFixture(t, func(base postgres.IUnitOfWorker[exercise.CatalogRepository]) postgres.IUnitOfWorker[exercise.CatalogRepository] {
				return lateRunWorker{base: base, start: func() { run = f.run(t, true) }}
			})

			err := remove(t, f)

			require.ErrorIs(t, err, exerciseModel.ErrExerciseTestLabRunning.Err())
			require.True(t, f.hasRun(run))
		})
	}
}
