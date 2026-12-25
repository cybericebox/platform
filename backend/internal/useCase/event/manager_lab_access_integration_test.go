package event_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	labAccessModel "github.com/cybericebox/platform/backend/internal/model/labAccess"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// A role of the old model commits in the transaction of the staff page. What must follow it outside the database is written in that
// transaction too: a process that dies right after the commit leaves nothing undone. The pass of the lab access does what the
// after-commit step would have done.

func (f *standFixture) person(t *testing.T, mail string) uuid.UUID {
	t.Helper()
	id := uuid.Must(uuid.NewV7())
	_, err := f.db.Pool.Exec(context.Background(), `INSERT INTO users (id, email, first_name, last_name, role, status, email_confirmed, last_seen, created_at)
VALUES ($1, $2, 'A', 'B', 'user', 'active', true, now(), now())`, id, mail)
	require.NoError(t, err)
	return id
}

// commitWithoutAfter makes the change in a transaction, commits it and never runs the step after the commit: the process died there.
func (f *standFixture) commitWithoutAfter(t *testing.T, uc *event.EventUseCase, change func(ctx context.Context, repo event.IRepository) error) {
	t.Helper()
	ctx := context.Background()
	txCtx, repo, unit, err := postgres.NewUnitOfWorker[event.IRepository](postgres.NewUoWFactory(f.db.Pool)).UnitOfWork(ctx)
	require.NoError(t, err)
	defer func() { _ = unit.Restore() }()
	require.NoError(t, change(txCtx, repo))
	require.NoError(t, unit.Save())
}

func (f *standFixture) ucWith(agent *dropAgent) *event.EventUseCase {
	return event.NewEventUseCase(event.Dependencies{
		Repo: f.db.Queries, UoW: postgres.NewUnitOfWorker[event.IRepository](postgres.NewUoWFactory(f.db.Pool)),
		Infra: agent, InfrastructureCapability: standCapability{}, Topologies: f.topologies,
		SignalPublishers: event.NewOutboxSignalPublisherFactory(time.Now),
	})
}

func TestManagerChange_TheLabAccessOfTheModeratorsIsRequestedInTheTransaction(t *testing.T) {
	f := newStandFixture(t)
	ctx := context.Background()
	f.pass(t)
	uc := f.ucWith(&dropAgent{standAgent: f.agent})
	moderators, err := f.db.Queries.GetModeratorsTeam(ctx, f.eventID)
	require.NoError(t, err)
	syncs := func() int {
		return f.count(t, `SELECT count(*) FROM event_lab_access_syncs WHERE event_team_id = $1`, moderators.ID)
	}
	person := f.person(t, "late-mod@x.test")
	_, err = f.db.Pool.Exec(ctx, `DELETE FROM event_lab_access_syncs WHERE event_team_id = $1`, moderators.ID)
	require.NoError(t, err)
	f.commitWithoutAfter(t, uc, func(ctx context.Context, repo event.IRepository) error {
		_, _, err := uc.SetEventManagerIn(ctx, repo, f.eventID, event.SetEventManagerInput{UserID: person, Role: 1})
		return err
	})
	require.NotZero(t, syncs(), "the request for the lab access of the moderators was not written with the role")
}

// A dropping agent: the VPN client of a person who stopped being a moderator.
type dropAgent struct {
	*standAgent
	deleted []string
	fail    bool
}

// The lab access policy of the group: with it the use case derives the moderators' access from the managers.
func (a *dropAgent) SetLabGroupVPNDisabled(context.Context, string, bool) error { return nil }
func (a *dropAgent) SetLabGroupSuspended(context.Context, string, bool) error   { return nil }
func (a *dropAgent) ReconcileLabGroupAccess(context.Context, string, []labAccessModel.ClientPolicy) error {
	return nil
}

func (a *dropAgent) DeleteLabClient(_ context.Context, group, client string) error {
	if a.fail {
		return errors.New("the agent is down")
	}
	a.deleted = append(a.deleted, group+"/"+client)
	return nil
}

func TestManagerChange_TheClientOfAFormerModeratorIsDroppedByThePassEvenIfTheCommitStepNeverRan(t *testing.T) {
	f := newStandFixture(t)
	ctx := context.Background()
	f.pass(t)
	agent := &dropAgent{standAgent: f.agent}
	uc := f.ucWith(agent)
	person := f.person(t, "former-mod@x.test")
	f.commitWithoutAfter(t, uc, func(ctx context.Context, repo event.IRepository) error {
		_, _, err := uc.SetEventManagerIn(ctx, repo, f.eventID, event.SetEventManagerInput{UserID: person, Role: 1})
		return err
	})
	f.commitWithoutAfter(t, uc, func(ctx context.Context, repo event.IRepository) error {
		_, err := uc.RemoveEventManagerIn(ctx, repo, f.eventID, person)
		return err
	})
	require.Equal(t, 1, f.count(t, `SELECT count(*) FROM event_lab_client_drops WHERE user_id = $1`, person), "the drop is not written in the transaction")
	require.Empty(t, agent.deleted)

	// The agent is down: the drop stays for the next pass.
	agent.fail = true
	require.Error(t, uc.DropPendingLabClients(ctx))
	require.Equal(t, 1, f.count(t, `SELECT count(*) FROM event_lab_client_drops WHERE user_id = $1`, person))
	agent.fail = false
	require.NoError(t, uc.ReconcilePendingLabAccess(ctx))
	require.Len(t, agent.deleted, 1)
	require.Zero(t, f.count(t, `SELECT count(*) FROM event_lab_client_drops WHERE user_id = $1`, person))

	// A person made a moderator again before the pass keeps the client.
	f.commitWithoutAfter(t, uc, func(ctx context.Context, repo event.IRepository) error {
		if _, _, err := uc.SetEventManagerIn(ctx, repo, f.eventID, event.SetEventManagerInput{UserID: person, Role: 1}); err != nil {
			return err
		}
		_, err := uc.RemoveEventManagerIn(ctx, repo, f.eventID, person)
		return err
	})
	f.commitWithoutAfter(t, uc, func(ctx context.Context, repo event.IRepository) error {
		_, _, err := uc.SetEventManagerIn(ctx, repo, f.eventID, event.SetEventManagerInput{UserID: person, Role: 1})
		return err
	})
	require.NoError(t, uc.DropPendingLabClients(ctx))
	require.Len(t, agent.deleted, 1, "the client of a moderator was dropped")
}
