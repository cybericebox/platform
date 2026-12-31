package event

import (
	"context"
	"errors"
	"testing"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"
	"go.uber.org/mock/gomock"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	postgresMocks "github.com/cybericebox/platform/backend/internal/delivery/repository/postgres/mocks"
)

// goneInfra is a cluster that accepts the deletion of a group and may keep the group for a while.
type goneInfra struct {
	vpnLifecycleInfra
	destroyed []string
	exists    bool
	fail      map[string]bool
}

func (i *goneInfra) DestroyLabGroup(_ context.Context, group string) error {
	if i.fail[group] {
		return errors.New("agent unavailable")
	}
	i.destroyed = append(i.destroyed, group)
	return nil
}

func (i *goneInfra) LabGroupExists(context.Context, string) (bool, error) { return i.exists, nil }

func deletedEventFixture(t *testing.T) (*postgresMocks.MockQuerier, *goneInfra, *EventUseCase, postgres.EventTeamGroupAllocation, uuid.UUID, uuid.UUID) {
	q := postgresMocks.NewMockQuerier(gomock.NewController(t))
	allowJournal(q)
	g, eventID, teamID := capsGroupRow(t)
	infra := &goneInfra{}
	u := NewEventUseCase(Dependencies{Repo: q, UoW: vpnLifecycleWorker{q}, Infra: infra})
	u.SetLifecycleControls(true)
	q.EXPECT().IsOwnedRetainedLabGroup(gomock.Any(), gomock.Any()).Return(true, nil).AnyTimes()
	return q, infra, u, g, eventID, teamID
}

// The stands of a deleted event are destroyed and their rows stop holding room, although the lifecycle still
// owns them: nothing is retained for an event that no longer exists.
func TestDeletedEventStandsAreDestroyedAndSettled(t *testing.T) {
	q, infra, u, g, eventID, teamID := deletedEventFixture(t)
	q.EXPECT().ListPendingLabGroupCleanupRequests(gomock.Any()).Return([]string{g.LabGroupName}, nil)
	q.EXPECT().ListExistingEventIDs(gomock.Any(), []uuid.UUID{eventID}).Return(nil, nil)
	var labs []postgres.UpdateEventTeamLabParams
	var group postgres.UpdateEventTeamLabGroupParams
	expectSettle(q, teamID, g, []postgres.EventTeamLab{capsLabRow(eventID, teamID, g.LabGroupName)}, &labs, &group)
	q.EXPECT().MarkLabGroupCleanupRequestDestroyed(gomock.Any(), gomock.Any()).Return(int64(1), nil)

	require.NoError(t, u.CleanupQueuedLabGroups(context.Background()))
	require.Equal(t, []string{g.LabGroupName}, infra.destroyed)
	require.Equal(t, "Deleted", group.RetirementState)
	require.Len(t, labs, 1)
	require.Equal(t, "Deleted", labs[0].ActualState)
}

// Without the cluster's confirmation nothing is settled: the rows keep their room and the request stays.
func TestDeletedEventStandsStayHeldUntilConfirmed(t *testing.T) {
	q, infra, u, g, eventID, _ := deletedEventFixture(t)
	infra.exists = true
	q.EXPECT().ListPendingLabGroupCleanupRequests(gomock.Any()).Return([]string{g.LabGroupName}, nil).Times(2)
	q.EXPECT().ListExistingEventIDs(gomock.Any(), []uuid.UUID{eventID}).Return(nil, nil).Times(2)

	require.NoError(t, u.CleanupQueuedLabGroups(context.Background()))
	require.NoError(t, u.CleanupQueuedLabGroups(context.Background()))
	require.Len(t, infra.destroyed, 2, "the deletion is asked again")
}

func TestOneFailingGroupDoesNotBlockTheQueue(t *testing.T) {
	q := postgresMocks.NewMockQuerier(gomock.NewController(t))
	infra := &goneInfra{fail: map[string]bool{"e-broken": true}}
	u := NewEventUseCase(Dependencies{Repo: q, Infra: infra})
	q.EXPECT().ListPendingLabGroupCleanupRequests(gomock.Any()).Return([]string{"e-broken", "e-fine"}, nil)
	q.EXPECT().MarkLabGroupCleanupRequestDestroyed(gomock.Any(), gomock.Any()).Return(int64(1), nil)

	require.Error(t, u.CleanupQueuedLabGroups(context.Background()))
	require.Equal(t, []string{"e-fine"}, infra.destroyed)
}

// An existing event keeps its retained stands, as before.
func TestExistingEventKeepsItsRetainedStands(t *testing.T) {
	q, infra, u, g, eventID, _ := deletedEventFixture(t)
	q.EXPECT().ListPendingLabGroupCleanupRequests(gomock.Any()).Return([]string{g.LabGroupName}, nil)
	q.EXPECT().ListExistingEventIDs(gomock.Any(), []uuid.UUID{eventID}).Return([]uuid.UUID{eventID}, nil)

	require.NoError(t, u.CleanupQueuedLabGroups(context.Background()))
	require.Empty(t, infra.destroyed)
}
