package event_test

import (
	"context"
	"encoding/json"
	"errors"
	"sync"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/exerciseRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/participantPreviewRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/userRepo"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventChallengeModel "github.com/cybericebox/platform/backend/internal/model/eventChallenge"
	exerciseModel "github.com/cybericebox/platform/backend/internal/model/exercise"
	preview "github.com/cybericebox/platform/backend/internal/model/participantPreview"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	userModel "github.com/cybericebox/platform/backend/internal/model/user"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
	event "github.com/cybericebox/platform/backend/internal/useCase/event"
)

// slowPreviewLabs is a laboratory that answers when the test lets it: entered gets a value when a deploy or a
// removal begins, release lets one finish.
type slowPreviewLabs struct {
	previewLabsFake
	mu               sync.Mutex
	entered, release chan struct{}
	slow             bool
	failure          error
	deployed         []uuid.UUID
	destroyed        []uuid.UUID
}

func (l *slowPreviewLabs) wait(ctx context.Context) error {
	l.mu.Lock()
	slow := l.slow
	l.mu.Unlock()
	if !slow {
		return nil
	}
	l.entered <- struct{}{}
	select {
	case <-l.release:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

func (l *slowPreviewLabs) DeployEventPreviewVariantTest(ctx context.Context, _, _, _, _ uuid.UUID, _ time.Duration) (exerciseModel.DeployHandle, error) {
	if err := l.wait(ctx); err != nil {
		return exerciseModel.DeployHandle{}, err
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.failure != nil {
		return exerciseModel.DeployHandle{}, l.failure
	}
	id := uuid.Must(uuid.NewV7())
	l.deployed = append(l.deployed, id)
	return exerciseModel.DeployHandle{Group: id.String()}, nil
}

func (l *slowPreviewLabs) DestroyDeployTest(ctx context.Context, _, id uuid.UUID) error {
	if err := l.wait(ctx); err != nil {
		return err
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	l.destroyed = append(l.destroyed, id)
	return nil
}

func (l *slowPreviewLabs) ListTestDeploys(context.Context, uuid.UUID, uuid.UUID) ([]exerciseModel.TestDeploy, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	rows := []exerciseModel.TestDeploy{}
	for _, id := range l.deployed {
		rows = append(rows, exerciseModel.TestDeploy{ID: id, ExpiresAt: time.Now().Add(time.Hour)})
	}
	return rows, nil
}

func (l *slowPreviewLabs) hold(slow bool) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.slow = slow
}

type previewTxFixture struct {
	db                                    *testhelpers.TestDB
	uc                                    *event.EventUseCase
	labs                                  *slowPreviewLabs
	event, user, selection, task, variant uuid.UUID
}

func newPreviewTxFixture(t *testing.T) *previewTxFixture {
	t.Helper()
	db := testhelpers.SetupTestDB(t)
	// The pool is smaller than the calls made while the laboratory works: a call that held a connection over the
	// laboratory, or waited for another one under a lock, would not come back.
	db.Limit(t, 2)
	ctx := context.Background()
	now := time.Now()
	user, err := userRepo.New(db.Queries).Create(ctx, userModel.NewIncompleteUser(uuid.Must(uuid.NewV7()), "staff@preview.test", now))
	require.NoError(t, err)
	value, err := eventModel.NewEvent("preview", "Preview", now.Add(-time.Hour), time.Time{}, user.ID, now)
	require.NoError(t, err)
	created, err := eventRepo.New(db.Queries).Create(ctx, value)
	require.NoError(t, err)
	_, err = db.Pool.Exec(ctx, `UPDATE events SET infrastructure_allowed = true WHERE id = $1`, created.ID)
	require.NoError(t, err)

	mustUseEveryModule(t, db, user.ID)

	exercises := exerciseRepo.New(db.Queries)
	exercise, err := exerciseModel.NewExercise("Preview task", "desc", []string{"web"}, uuid.Nil, now)
	require.NoError(t, err)
	exercise.AccessLevel, exercise.OriginEventID = exerciseModel.AccessOriginEvent, uuid.NullUUID{UUID: created.ID, Valid: true}
	exercise, err = exercises.Create(ctx, exercise)
	require.NoError(t, err)
	f := &previewTxFixture{db: db, event: created.ID, user: user.ID, task: uuid.Must(uuid.NewV7()), variant: uuid.Must(uuid.NewV7())}
	variant := exerciseModel.Variant{ID: f.variant, Tasks: []exerciseModel.Task{{ID: f.task, Name: "Find the flag", Description: json.RawMessage(`{"blocks":[]}`), Difficulty: exerciseModel.DifficultyEasy, Check: exerciseModel.FlagCheck("ICE{preview}")}}}
	variant.Topology.Devices = []exerciseModel.Device{{Name: "target"}}
	version, err := exercises.ForceUpsertDraft(ctx, exercise.ID, uuid.Must(uuid.NewV7()), exerciseModel.ExerciseVersion{Variants: []exerciseModel.Variant{variant}}, now, uuid.NullUUID{})
	require.NoError(t, err)
	_, err = exercises.Publish(ctx, exercise.ID, now)
	require.NoError(t, err)
	f.selection = uuid.NewV5(uuid.NamespaceURL, "cybericebox:participant-preview:"+version.ID.String()+":"+f.variant.String())
	require.NoError(t, participantPreviewRepo.New(db.Queries).SaveConfiguration(ctx, created.ID, []preview.Selection{{ID: f.selection, ExerciseVersionID: version.ID, VariantID: f.variant}}, false, now))

	f.labs = &slowPreviewLabs{entered: make(chan struct{}, 8), release: make(chan struct{})}
	f.uc = event.NewEventUseCase(event.Dependencies{Repo: db.Queries, UoW: postgres.NewUnitOfWorker[event.IRepository](postgres.NewUoWFactory(db.Pool)), PreviewLabs: f.labs})
	return f
}

// within gives a call a deadline: a call that waits for the laboratory of another one fails instead of hanging.
func (f *previewTxFixture) within(t *testing.T) context.Context {
	t.Helper()
	ctx, cancel := context.WithTimeout(rbac.ContextWithCurrentUserSession(withAnyStaff(context.Background(), f.event), rbac.Claims{UserID: f.user}), 20*time.Second)
	t.Cleanup(cancel)
	return ctx
}

func (f *previewTxFixture) start(t *testing.T) error {
	t.Helper()
	_, err := f.uc.StartPreviewRun(f.within(t), f.event, f.user, f.selection, 0)
	return err
}

// startSlow begins a start and returns when the laboratory has it.
func (f *previewTxFixture) startSlow(t *testing.T) <-chan error {
	t.Helper()
	f.labs.hold(true)
	done := make(chan error, 1)
	ctx := f.within(t)
	go func() {
		_, err := f.uc.StartPreviewRun(ctx, f.event, f.user, f.selection, 0)
		done <- err
	}()
	select {
	case <-f.labs.entered:
	case err := <-done:
		t.Fatalf("the start ended before the laboratory was asked: %v", err)
	}
	return done
}

func (f *previewTxFixture) finish(t *testing.T, done <-chan error) error {
	t.Helper()
	f.labs.release <- struct{}{}
	return <-done
}

func TestPreviewStart_ASlowLaboratoryHoldsNothing(t *testing.T) {
	f := newPreviewTxFixture(t)
	done := f.startSlow(t)

	var wg sync.WaitGroup
	again := make([]error, 6)
	for i := range again {
		wg.Add(1)
		go func() {
			defer wg.Done()
			again[i] = f.start(t)
		}()
	}
	wg.Wait()
	for _, err := range again {
		assert.ErrorIs(t, err, preview.ErrStarting.Err(), "a second press is told, it does not wait")
	}
	_, err := f.uc.SubmitPreviewFlag(f.within(t), f.event, f.user, f.selection, f.task, "ICE{preview}", eventChallengeModel.Choice{})
	assert.ErrorIs(t, err, preview.ErrStarting.Err())
	board, err := f.uc.PreviewBoard(f.within(t), f.event, f.user)
	require.NoError(t, err)
	require.Len(t, board.Challenges, 1)
	assert.Nil(t, board.Challenges[0].PreviewRunID, "a laboratory that is starting is no run yet")
	_, err = f.uc.PreviewLabStatus(f.within(t), f.event, f.user, f.selection)
	assert.ErrorIs(t, err, preview.ErrUnavailable.Err())

	require.NoError(t, f.finish(t, done))
	f.labs.hold(false)
	require.NoError(t, f.start(t), "the running one is reused")
	assert.Len(t, f.labs.deployed, 1)
}

func TestPreviewStart_EndedWhileStartingRemovesTheLaboratory(t *testing.T) {
	f := newPreviewTxFixture(t)
	done := f.startSlow(t)
	require.NoError(t, f.uc.EndPreviewRun(f.within(t), f.event, f.user, f.selection))
	f.labs.hold(false)
	assert.ErrorIs(t, f.finish(t, done), preview.ErrUnavailable.Err())
	assert.Equal(t, f.labs.deployed, f.labs.destroyed)
	require.NoError(t, f.start(t))
}

func TestPreviewStart_AFailedDeployLeavesNoClaim(t *testing.T) {
	f := newPreviewTxFixture(t)
	f.labs.failure = errors.New("no room")
	assert.Error(t, f.start(t))
	f.labs.failure = nil
	require.NoError(t, f.start(t))
}

// A process that stopped between the claim and the result leaves a claim: it runs out, and the next press starts anew.
func TestPreviewStart_AnAbandonedClaimRunsOut(t *testing.T) {
	f := newPreviewTxFixture(t)
	claim := preview.NewRun(f.event, f.user, f.selection, time.Now())
	claim.Starting = true
	claim.ExpiresAt = time.Now().Add(time.Minute)
	runs := participantPreviewRepo.New(f.db.Queries)
	require.NoError(t, runs.Save(context.Background(), claim))
	assert.ErrorIs(t, f.start(t), preview.ErrStarting.Err())
	claim.ExpiresAt = time.Now().Add(-time.Second)
	require.NoError(t, runs.Save(context.Background(), claim))
	require.NoError(t, f.start(t))
	assert.Len(t, f.labs.deployed, 1)
}

func TestPreviewEnd_ASlowRemovalHoldsNothing(t *testing.T) {
	for name, end := range map[string]func(*previewTxFixture, context.Context) error{
		"one run": func(f *previewTxFixture, ctx context.Context) error {
			return f.uc.EndPreviewRun(ctx, f.event, f.user, f.selection)
		},
		"all runs": func(f *previewTxFixture, ctx context.Context) error { return f.uc.EndPreviewRuns(ctx, f.event, f.user) },
		"the laboratory": func(f *previewTxFixture, ctx context.Context) error {
			return f.uc.StopOwnTestLab(ctx, f.event, f.user, f.labs.deployed[0])
		},
	} {
		t.Run(name, func(t *testing.T) {
			f := newPreviewTxFixture(t)
			require.NoError(t, f.start(t))
			f.labs.hold(true)
			done := make(chan error, 1)
			ctx := f.within(t)
			go func() { done <- end(f, ctx) }()
			<-f.labs.entered
			_, err := f.uc.PreviewBoard(f.within(t), f.event, f.user)
			assert.NoError(t, err)
			_, err = f.uc.UnlockPreviewHint(f.within(t), f.event, f.user, f.selection, f.task, uuid.Nil)
			assert.ErrorIs(t, err, preview.ErrUnavailable.Err(), "the lock of the runs is free")
			require.NoError(t, f.finish(t, done))
			assert.Equal(t, f.labs.deployed, f.labs.destroyed)
			_, err = participantPreviewRepo.New(f.db.Queries).Get(context.Background(), f.event, f.user, f.selection)
			assert.Error(t, err, "the run is gone")
		})
	}
}
