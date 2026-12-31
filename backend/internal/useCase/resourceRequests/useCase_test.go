package resourceRequestsUseCase

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	calModel "github.com/cybericebox/platform/backend/internal/model/resourceCalendar"
	exerciseUseCase "github.com/cybericebox/platform/backend/internal/useCase/exercise"
	calendarUseCase "github.com/cybericebox/platform/backend/internal/useCase/resourceCalendar"
)

type fakeChanges struct {
	list  []calendarUseCase.ChangeRequestView
	rooms map[uuid.UUID]calendarUseCase.RequestRoomView
}

func (f fakeChanges) ListResourceChangeRequests(context.Context, []calModel.ChangeStatus, *uuid.UUID) ([]calendarUseCase.ChangeRequestView, error) {
	return f.list, nil
}

func (f fakeChanges) GetResourceChangeRequest(context.Context, uuid.UUID) (calendarUseCase.ChangeRequestView, error) {
	return f.list[0], nil
}

func (f fakeChanges) PreviewResourceChanges(context.Context, []uuid.UUID) (map[uuid.UUID]calendarUseCase.RequestRoomView, error) {
	return f.rooms, nil
}

func (f fakeChanges) ClusterFreeCapacity(context.Context) (calendarUseCase.FreeCapacityView, error) {
	return calendarUseCase.FreeCapacityView{Free: calendarUseCase.Amount{CPUMillicores: 1000, MemoryBytes: 1 << 30}}, nil
}

type fakeMachines struct {
	list []exerciseUseCase.ElevationView
}

func (f fakeMachines) ListElevations(context.Context, []string, []uuid.UUID) ([]exerciseUseCase.ElevationView, error) {
	return f.list, nil
}

func (f fakeMachines) GetElevation(context.Context, uuid.UUID) (exerciseUseCase.ElevationView, error) {
	return f.list[0], nil
}

func (f fakeMachines) PeopleNames(_ context.Context, ids []uuid.UUID) map[uuid.UUID]string {
	out := map[uuid.UUID]string{}
	for _, id := range ids {
		out[id] = "Name"
	}
	return out
}

type grants []rights.Right

func (g grants) Grants(context.Context, uuid.UUID) (rights.Grants, error) {
	return rights.Grants{All: []rights.Grant{{Rights: g}}}, nil
}

type oneModuleGrants struct{}

func (oneModuleGrants) Grants(context.Context, uuid.UUID) (rights.Grants, error) {
	held := []rights.Grant{{Rights: []rights.Right{rights.ModuleList, rights.ModuleElevationDecide, rights.InfraView, rights.InfraOperate}}}
	return rights.Grants{Modules: map[uuid.UUID][]rights.Grant{uuid.Must(uuid.NewV7()): held}}, nil
}

func as(held ...rights.Right) context.Context {
	ctx := rbac.ContextWithCurrentUserSession(context.Background(), rbac.Claims{UserID: uuid.Must(uuid.NewV7())})
	return rights.WithChecker(ctx, rights.NewChecker(grants(held), rights.FactorsOff, nil))
}

func TestResourceRequestsShowTheKindsOfTheCallersRights(t *testing.T) {
	at := time.Date(2026, 9, 29, 0, 0, 0, 0, time.UTC)
	change := calendarUseCase.ChangeRequestView{ID: uuid.Must(uuid.NewV7()), RequestedBy: uuid.Must(uuid.NewV7()), RequestedAt: at,
		Status: calModel.ChangePending, EventName: "Event", CurrentFrom: at, CurrentTo: at.Add(time.Hour)}
	elevation := exerciseUseCase.ElevationView{ID: uuid.Must(uuid.NewV7()), Status: "pending", RequestedAt: at.Add(time.Hour), ExerciseName: "Module",
		Requested: []exerciseUseCase.ElevationDevice{{CPUMillicores: 2000, MemoryBytes: 1 << 20}}}
	u := New(fakeChanges{list: []calendarUseCase.ChangeRequestView{change},
		rooms: map[uuid.UUID]calendarUseCase.RequestRoomView{change.ID: {Fits: true}}},
		fakeMachines{list: []exerciseUseCase.ElevationView{elevation}})

	page, err := u.ResourceRequests(as(rights.InfraView, rights.InfraOperate, rights.ModuleElevationDecide, rights.ModuleList), Filter{})
	require.NoError(t, err)
	require.Equal(t, 2, page.Total)
	require.Equal(t, []string{KindMachines, KindReservationChange}, []string{page.Items[0].Kind, page.Items[1].Kind})
	require.False(t, *page.Items[0].Fits, "2000m asked, 1000m free")
	require.True(t, *page.Items[1].Fits)
	require.Equal(t, "Name", page.Items[1].RequestedByName)

	second, err := u.ResourceRequests(as(rights.InfraView, rights.InfraOperate, rights.ModuleElevationDecide, rights.ModuleList), Filter{Page: 2, PageSize: 1})
	require.NoError(t, err)
	require.Len(t, second.Items, 1)
	require.Equal(t, change.ID, second.Items[0].ID)
	beyond, err := u.ResourceRequests(as(rights.InfraView, rights.InfraOperate), Filter{Page: 9, PageSize: 1})
	require.NoError(t, err)
	require.Empty(t, beyond.Items)

	for _, c := range []struct {
		filter Filter
		first  string
	}{
		{Filter{SortBy: SortSubject, Ascending: true}, KindReservationChange}, // Event before Module
		{Filter{SortBy: SortSubject}, KindMachines},
		{Filter{Ascending: true}, KindReservationChange},
		{Filter{SortBy: SortFits, Ascending: true}, KindMachines},
		{Filter{SortBy: SortAsked, Ascending: true}, KindMachines},              // the change asks no size: last
		{Filter{SortBy: SortRequester, Ascending: true}, KindReservationChange}, // the module's request names nobody
	} {
		sorted, sortErr := u.ResourceRequests(as(rights.InfraView, rights.InfraOperate, rights.ModuleElevationDecide, rights.ModuleList), c.filter)
		require.NoError(t, sortErr)
		require.Equal(t, c.first, sorted.Items[0].Kind, "%+v", c.filter)
	}
	watcher, err := u.ResourceRequests(as(rights.InfraView, rights.ModuleElevationDecide, rights.ModuleList), Filter{})
	require.NoError(t, err)
	require.Equal(t, 1, watcher.Total, "who only watches the infrastructure decides no change")

	// A grant of either right on one module opens nothing: no list, no total, no card.
	attacker := rbac.ContextWithCurrentUserSession(context.Background(), rbac.Claims{UserID: uuid.Must(uuid.NewV7())})
	attacker = rights.WithChecker(attacker, rights.NewChecker(oneModuleGrants{}, rights.FactorsOff, nil))
	page, err = u.ResourceRequests(attacker, Filter{})
	require.NoError(t, err)
	require.Zero(t, page.Total)
	_, err = u.ResourceRequest(attacker, KindMachines, elevation.ID)
	require.Error(t, err)
	_, err = u.ResourceRequest(attacker, KindReservationChange, change.ID)
	require.Error(t, err)

	only, err := u.ResourceRequests(as(rights.ModuleElevationDecide, rights.ModuleList), Filter{})
	require.NoError(t, err)
	require.Equal(t, 1, only.Total)
	_, err = u.ResourceRequest(as(rights.ModuleElevationDecide, rights.ModuleList), KindReservationChange, change.ID)
	require.Error(t, err)

	card, err := u.ResourceRequest(as(rights.ModuleElevationDecide, rights.ModuleList), KindMachines, elevation.ID)
	require.NoError(t, err)
	require.EqualValues(t, 1000, card.Room.Missing.CPUMillicores)
}
