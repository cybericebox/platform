package useCase

import (
	"context"
	"errors"
	"sync"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventConfigRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/eventRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/resourceCalendarRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/userRepo"
	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	eventConfigModel "github.com/cybericebox/platform/backend/internal/model/eventConfig"
	infraModel "github.com/cybericebox/platform/backend/internal/model/infrastructure"
	userModel "github.com/cybericebox/platform/backend/internal/model/user"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
	eventUseCase "github.com/cybericebox/platform/backend/internal/useCase/event"
	calendarUseCase "github.com/cybericebox/platform/backend/internal/useCase/resourceCalendar"
)

// runCalendarFixture is two events started by the button over one agent that holds the reservation of one of them at a
// time: the windows are apart until the start moves them together.
type runCalendarFixture struct {
	db       *testhelpers.TestDB
	events   *eventUseCase.EventUseCase
	calendar *calendarUseCase.ResourceCalendarUseCase
	owner    uuid.UUID
	a, b     uuid.UUID
}

func newRunCalendarFixture(t *testing.T) *runCalendarFixture {
	t.Helper()
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	now := time.Now()
	creator, err := userRepo.New(db.Queries).Create(ctx, userModel.NewIncompleteUser(uuid.Must(uuid.NewV7()), "runcal@test.test", now))
	require.NoError(t, err)
	seen := now
	cpu, mem := int64(6000), int64(64<<30)
	agent := infraModel.AgentRecord{AgentRegistration: infraModel.AgentRegistration{ID: uuid.Must(uuid.NewV7()), Name: "a", Enabled: true, CapacityCPUMillicores: &cpu, CapacityMemoryBytes: &mem, CapacitySeenAt: &seen}}
	calendar := calendarUseCase.New(calendarUseCase.Dependencies{
		Store: resourceCalendarRepo.New(db.Queries), Tx: calendarTx{uow: postgres.NewUnitOfWorker[resourceCalendarRepo.Queries](postgres.NewUoWFactory(db.Pool))},
		Agents: &fixedAgents{agent}, Events: eventRepo.New(db.Queries), Configs: eventConfigRepo.New(db.Queries),
		Planner: fixedPlanner{need: calendarUseCase.Need{Teams: 4, PerTeam: calendarUseCase.Amount{CPUMillicores: 1000, MemoryBytes: 2 << 30}}},
		Config:  calendarUseCase.DefaultConfig(),
	})
	events := eventUseCase.NewEventUseCase(eventUseCase.Dependencies{Repo: db.Queries, UoW: postgres.NewUnitOfWorker[eventUseCase.IRepository](postgres.NewUoWFactory(db.Pool))})
	events.SetResourceGate(calendar)
	f := &runCalendarFixture{db: db, events: events, calendar: calendar, owner: creator.ID}
	make := func(tag string, startIn, finishIn, windowFrom, windowTo time.Duration) uuid.UUID {
		ev, newErr := eventModel.NewEvent(tag, tag, now.Add(-24*time.Hour), time.Time{}, creator.ID, now)
		require.NoError(t, newErr)
		created, createErr := eventRepo.New(db.Queries).Create(ctx, ev)
		require.NoError(t, createErr)
		config := eventConfigModel.NewEventConfig(created.ID, now)
		team := eventConfigModel.ParticipationTeam
		config.Participation = &team
		_, cfgErr := eventConfigRepo.New(db.Queries).Create(ctx, config)
		require.NoError(t, cfgErr)
		_, execErr := db.Pool.Exec(ctx, `UPDATE events SET lifecycle_configured = true, publish_at = $2, start_at = $3, finish_at = $4, withdraw_at = $5,
			start_mode = 1, countdown_seconds = 10 WHERE id = $1`, created.ID, now.Add(-48*time.Hour), now.Add(startIn), now.Add(finishIn), now.Add(finishIn+24*time.Hour))
		require.NoError(t, execErr)
		_, execErr = db.Pool.Exec(ctx, `INSERT INTO event_stages (id, event_id, name, opens_at, closes_at, start_mode, countdown_seconds, created_at, updated_at)
			SELECT gen_random_uuid(), id, '', start_at, finish_at, start_mode, countdown_seconds, now(), now() FROM events WHERE id = $1`, created.ID)
		require.NoError(t, execErr)
		teams := 4
		from, to := now.Add(windowFrom), now.Add(windowTo)
		_, setErr := calendar.SetEventResourceReservation(ctx, created.ID, calendarUseCase.EventReservationInput{WindowStart: &from, WindowEnd: &to, Teams: &teams}, creator.ID)
		require.NoError(t, setErr)
		return created.ID
	}
	f.a = make("run-a", 2*time.Hour, 3*time.Hour, time.Hour, 3*time.Hour+30*time.Minute)
	f.b = make("run-b", 5*time.Hour, 6*time.Hour, 4*time.Hour, 6*time.Hour+30*time.Minute)
	return f
}

func (f *runCalendarFixture) startedAt(t *testing.T, id uuid.UUID) *time.Time {
	t.Helper()
	var started *time.Time
	require.NoError(t, f.db.Pool.QueryRow(context.Background(), `SELECT started_at FROM events WHERE id = $1`, id).Scan(&started))
	return started
}

// Two events start at once and the laboratory has room for one: exactly one starts, the other is refused and its schedule
// is as it was. The room check, the guarded write and the window of the reservation are one transaction under the lock.
func TestRunCalendar_TwoStartsOneRoom(t *testing.T) {
	f := newRunCalendarFixture(t)
	var wg sync.WaitGroup
	errs := make([]error, 2)
	for i, id := range []uuid.UUID{f.a, f.b} {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, errs[i] = f.events.PressRun(context.Background(), id, eventUseCase.RunPressInput{StartAnyway: true}, f.owner)
		}()
	}
	wg.Wait()
	refused := 0
	for i, id := range []uuid.UUID{f.a, f.b} {
		started := f.startedAt(t, id)
		switch {
		case errs[i] == nil:
			assert.NotNil(t, started, "the winner is started")
		case errors.Is(errs[i], eventModel.ErrEventRunNoCapacity.Err()):
			refused++
			assert.Nil(t, started, "the loser is not written")
		default:
			t.Fatalf("event %d: %v", i, errs[i])
		}
	}
	assert.Equal(t, 1, refused, "exactly one is refused for room")
}

// A start does not hang on a calendar lock held by another decision: it waits a few seconds, once more, then says so and
// writes nothing.
func TestRunCalendar_HeldCalendarLockGivesBusy(t *testing.T) {
	f := newRunCalendarFixture(t)
	ctx := context.Background()
	holder, err := f.db.Pool.Begin(ctx)
	require.NoError(t, err)
	defer holder.Rollback(ctx)
	_, err = holder.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended('resource-calendar', 0))`)
	require.NoError(t, err)
	begun := time.Now()
	_, err = f.events.PressRun(ctx, f.a, eventUseCase.RunPressInput{StartAnyway: true}, f.owner)
	assert.ErrorIs(t, err, eventModel.ErrEventRunBusy.Err())
	assert.GreaterOrEqual(t, time.Since(begun), 2*calendarUseCase.RunLockWait-time.Second, "waited, once more")
	assert.Nil(t, f.startedAt(t, f.a), "nothing written")
	require.NoError(t, holder.Rollback(ctx))
	_, err = f.events.PressRun(ctx, f.a, eventUseCase.RunPressInput{StartAnyway: true}, f.owner)
	assert.NoError(t, err, "once the lock is free the start goes through")
}
