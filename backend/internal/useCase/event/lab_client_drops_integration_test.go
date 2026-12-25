package event_test

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	vpnModel "github.com/cybericebox/platform/backend/internal/model/vpn"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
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

// A hundred drops that can never be done must not hold back the drops behind them (the pass reads them by pages of a hundred, oldest first).
func TestLabClientDrops_ThoseThatCanNeverBeDoneDoNotBlockTheOthers(t *testing.T) {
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

// vpnRecorder remembers the configs it was asked to delete.
type vpnRecorder struct{ deleted []uuid.UUID }

func (v *vpnRecorder) StoreConfig(context.Context, uuid.UUID, vpnModel.Scope, uuid.NullUUID, string) error {
	return nil
}
func (v *vpnRecorder) GetConfig(context.Context, uuid.UUID, vpnModel.Scope, uuid.NullUUID) (string, error) {
	return "", nil
}
func (v *vpnRecorder) DeleteConfig(_ context.Context, user uuid.UUID, _ vpnModel.Scope, _ uuid.NullUUID) error {
	v.deleted = append(v.deleted, user)
	return nil
}

// A late drop (the agent was down) of a person who is by now an approved participant of the event must not delete the stored VPN
// config of the participant.
func TestLabClientDrops_ALateDropDoesNotDeleteTheConfigOfAParticipant(t *testing.T) {
	f := newStandFixture(t)
	ctx := context.Background()
	f.pass(t)
	person := f.person(t, "was-mod@x.test")
	_, err := f.db.Pool.Exec(ctx, `INSERT INTO event_lab_client_drops (event_id, user_id) VALUES ($1, $2)`, f.eventID, person)
	require.NoError(t, err)
	_, err = f.db.Pool.Exec(ctx, `INSERT INTO event_participants (event_id, user_id, status, created_at, team_id, team_role, pseudonym) VALUES ($1, $2, 2, now(), $3, 1, 'ZeroCool')`, f.eventID, person, f.blueID)
	require.NoError(t, err)
	vpn := &vpnRecorder{}
	uc := event.NewEventUseCase(event.Dependencies{
		Repo: f.db.Queries, UoW: postgres.NewUnitOfWorker[event.IRepository](postgres.NewUoWFactory(f.db.Pool)),
		Infra: &dropAgent{standAgent: f.agent}, InfrastructureCapability: standCapability{}, Topologies: f.topologies, VPN: vpn,
		SignalPublishers: event.NewOutboxSignalPublisherFactory(time.Now),
	})
	require.NoError(t, uc.DropPendingLabClients(ctx))
	require.Empty(t, vpn.deleted, "the config of an approved participant was deleted by the drop of the moderator they were")
}

// The stored config of the moderators group goes with the change itself, not with the agent: whoever joins a team while the agent is
// down is never handed it.
func TestLabClientDrops_TheStoredConfigGoesWithTheChange(t *testing.T) {
	f := newStandFixture(t)
	ctx := context.Background()
	f.pass(t)
	uc := event.NewEventUseCase(event.Dependencies{
		Repo: f.db.Queries, UoW: postgres.NewUnitOfWorker[event.IRepository](postgres.NewUoWFactory(f.db.Pool)),
		Infra: &pickyAgent{dropAgent: &dropAgent{standAgent: f.agent}}, InfrastructureCapability: standCapability{}, Topologies: f.topologies,
		SignalPublishers: event.NewOutboxSignalPublisherFactory(time.Now),
	})
	person := f.person(t, "mod@x.test")
	_, err := uc.SetEventManager(ctx, f.eventID, event.SetEventManagerInput{UserID: person, Role: 1})
	require.NoError(t, err)
	_, err = f.db.Pool.Exec(ctx, `INSERT INTO user_vpn_configs (id, user_id, scope, scope_ref, config, created_at, updated_at) VALUES (gen_random_uuid(), $1, $2, $3, 'x', now(), now())`, person, string(vpnModel.ScopeEvent), f.eventID)
	require.NoError(t, err)
	// The agent is down, so the request reports it; the change and the config are done.
	require.Error(t, uc.RemoveEventManager(ctx, f.eventID, person))
	var left int
	require.NoError(t, f.db.Pool.QueryRow(ctx, `SELECT count(*) FROM user_vpn_configs WHERE user_id = $1`, person).Scan(&left))
	require.Zero(t, left)
}
