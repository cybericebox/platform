package event_test

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	"github.com/cybericebox/backend/internal/delivery/repository/postgres"
	"github.com/cybericebox/backend/internal/useCase/event"
)

// pickyAgent deletes the client of one person only; the agent of the other clients is gone for good.
type pickyAgent struct {
	*dropAgent
	only string
}

func (a *pickyAgent) DeleteLabClient(ctx context.Context, group, client string) error {
	if client != a.only {
		return errors.New("the agent of this group is gone")
	}
	return a.dropAgent.DeleteLabClient(ctx, group, client)
}

// A hundred drops that can never be done must not hold back the drops behind them (the pass reads a page of a hundred, oldest first).
func TestHostile3_DropsThatCanNeverBeDoneDoNotBlockTheOthers(t *testing.T) {
	f := newStandFixture(t)
	ctx := context.Background()
	f.pass(t)
	probe := &dropAgent{standAgent: f.agent}
	uc := f.ucWith(probe)
	good := f.person(t, "good@x.test")
	_, err := f.db.Pool.Exec(ctx, `INSERT INTO event_lab_client_drops (event_id, user_id) VALUES ($1, $2)`, f.eventID, good)
	require.NoError(t, err)
	require.NoError(t, uc.DropPendingLabClients(ctx))
	require.Len(t, probe.deleted, 1)
	goodName := probe.deleted[0][strings.IndexByte(probe.deleted[0], '/')+1:]

	picky := &pickyAgent{dropAgent: &dropAgent{standAgent: f.agent}, only: goodName}
	uc = event.NewEventUseCase(event.Dependencies{
		Repo: f.db.Queries, UoW: postgres.NewUnitOfWorker[event.IRepository](postgres.NewUoWFactory(f.db.Pool)),
		Infra: picky, InfrastructureCapability: standCapability{}, Topologies: f.topologies,
		SignalPublishers: event.NewOutboxSignalPublisherFactory(time.Now),
	})
	_, err = f.db.Pool.Exec(ctx, `INSERT INTO event_lab_client_drops (event_id, user_id) SELECT $1, gen_random_uuid() FROM generate_series(1, 100)`, f.eventID)
	require.NoError(t, err)
	_, err = f.db.Pool.Exec(ctx, `INSERT INTO event_lab_client_drops (event_id, user_id) VALUES ($1, $2)`, f.eventID, good)
	require.NoError(t, err)
	_ = uc.DropPendingLabClients(ctx)
	require.Len(t, picky.deleted, 1, "the drop behind a hundred that cannot be done never runs")
}

// A drop that keeps failing is given up after a week, so the table does not grow for ever; a fresh one stays for the next pass.
func TestLabClientDrops_AnOldDropThatFailsIsGivenUp(t *testing.T) {
	f := newStandFixture(t)
	ctx := context.Background()
	f.pass(t)
	uc := event.NewEventUseCase(event.Dependencies{
		Repo: f.db.Queries, UoW: postgres.NewUnitOfWorker[event.IRepository](postgres.NewUoWFactory(f.db.Pool)),
		Infra: &pickyAgent{dropAgent: &dropAgent{standAgent: f.agent}}, InfrastructureCapability: standCapability{}, Topologies: f.topologies,
		SignalPublishers: event.NewOutboxSignalPublisherFactory(time.Now),
	})
	_, err := f.db.Pool.Exec(ctx, `INSERT INTO event_lab_client_drops (event_id, user_id, created_at) VALUES ($1, gen_random_uuid(), now() - interval '8 days'), ($1, gen_random_uuid(), now())`, f.eventID)
	require.NoError(t, err)
	require.Error(t, uc.DropPendingLabClients(ctx))
	var left int
	require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT count(*) FROM event_lab_client_drops`).Scan(&left))
	require.Equal(t, 1, left)
}
