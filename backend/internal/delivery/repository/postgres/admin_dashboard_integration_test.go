package postgres_test

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/dashboardRepo"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/platformStandRepo"
	eventStandModel "github.com/cybericebox/platform/backend/internal/model/eventStand"
	labBindingModel "github.com/cybericebox/platform/backend/internal/model/labBinding"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
)

func TestAdminDashboardQueries(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	repo := dashboardRepo.New(db.Queries)
	f := anSeed(t, db, "dash")
	now := anStart.Add(time.Hour) // the event started an hour ago and runs for four
	rtExec(
		t,
		db,
		`UPDATE events SET infrastructure_allowed = true, archive_at = NULL WHERE id = $1`,
		f.event,
	)
	rtExec(
		t,
		db,
		`INSERT INTO event_team_stands (event_team_id, event_id, status, generation, reason, created_at, updated_at, status_changed_at) VALUES ($1, $2, 3, 1, 'boom', $3, $3, $3)`,
		f.team,
		f.event,
		anStart,
	)

	failed, err := repo.FailedStands(ctx, now, 5)
	require.NoError(t, err)
	require.EqualValues(t, 1, failed.Total)
	require.Len(t, failed.Items, 1)
	require.Equal(t, f.event, failed.Items[0].ID)

	// The same stand with all its labs gone is removed, not failed.
	rtExec(t, db, `INSERT INTO lab_bindings (id, event_id, event_team_id, event_challenge_id, lab_group_name, lab_name, readiness, created_at)
		VALUES (gen_random_uuid(), $1, $2, $3, 'g', 'lab-a', $4, $5)`, f.event, f.team, f.challenge, int16(labBindingModel.ReadinessDestroyed), anStart)
	gone, err := repo.FailedStands(ctx, now, 5)
	require.NoError(t, err)
	require.Zero(t, gone.Total)
	require.Empty(t, gone.Items)
	rtExec(t, db, `DELETE FROM lab_bindings WHERE event_team_id = $1`, f.team)

	missing, err := repo.EventsWithoutReservation(ctx, now, now.Add(14*24*time.Hour), 5)
	require.NoError(t, err)
	require.EqualValues(t, 1, missing.Total, "a running stand event with no reservation")
	rtExec(
		t,
		db,
		`INSERT INTO resource_reservations (id, kind, event_id, starts_at, ends_at, teams, per_team_cpu_millicores, per_team_memory_bytes,
		largest_device_cpu_millicores, largest_device_memory_bytes, buffer_percent, dynamic_cpu_millicores, dynamic_memory_bytes, tail_gap_seconds,
		size_cpu_millicores, size_memory_bytes, placement, unplaced, per_team_snapshot_quota_bytes, dynamic_snapshot_quota_bytes, size_snapshot_quota_bytes, created_at, updated_at)
		VALUES (gen_random_uuid(), 'event', $1, $2, $3, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, '[]'::jsonb, 0, 0, 0, 0, now(), now())`,
		f.event,
		anStart.Add(-time.Hour),
		anStart.Add(6*time.Hour),
	)
	missing, err = repo.EventsWithoutReservation(ctx, now, now.Add(14*24*time.Hour), 5)
	require.NoError(t, err)
	require.Zero(t, missing.Total, "reserved now")

	current, err := repo.CurrentEvents(ctx, now, now.Add(7*24*time.Hour), 20)
	require.NoError(t, err)
	require.Len(t, current, 1)
	require.True(t, current[0].Running)
	require.EqualValues(t, 1, current[0].Participants)
	require.EqualValues(t, 1, current[0].StandsTotal)
	require.EqualValues(t, 0, current[0].StandsReady)

	total, oldest, err := repo.PendingElevations(ctx)
	require.NoError(t, err)
	require.Zero(t, total)
	require.Nil(t, oldest)
	waiting, since, err := repo.WaitingProposals(ctx)
	require.NoError(t, err)
	require.Zero(t, waiting)
	require.Nil(t, since)
	errors, err := repo.OpenErrors(ctx, 5)
	require.NoError(t, err)
	require.Zero(t, errors.Total)
	mail, err := repo.MailErrors(ctx, now.Add(-7*24*time.Hour))
	require.NoError(t, err)
	require.Zero(t, mail)
}

// The stand facets count per value under the other filters of the table and ignore the field's own filter.
func TestPlatformStandFacets(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	f := anSeed(t, db, "standfacet")
	rtExec(
		t,
		db,
		`INSERT INTO event_team_stands (event_team_id, event_id, status, generation, reason, created_at, updated_at, status_changed_at) VALUES ($1, $2, 3, 1, 'boom', $3, $3, $3)`,
		f.team,
		f.event,
		anStart,
	)
	repo := platformStandRepo.New(db.Queries)

	status, err := repo.StandFacet(ctx, "status", platformStandRepo.Filter{Statuses: []eventStandModel.Status{eventStandModel.StatusReady}})
	require.NoError(t, err)
	require.Equal(t, map[string]int64{"failed": 1}, status, "the status filter does not narrow the status facet")

	kind, err := repo.StandFacet(ctx, "kind", platformStandRepo.Filter{Statuses: []eventStandModel.Status{eventStandModel.StatusFailed}})
	require.NoError(t, err)
	require.EqualValues(t, 1, kind["event"]+kind["moderators"])

	none, err := repo.StandFacet(ctx, "kind", platformStandRepo.Filter{Statuses: []eventStandModel.Status{eventStandModel.StatusReady}})
	require.NoError(t, err)
	require.Empty(t, none, "the other filters narrow the facet")

	byEvent, err := repo.StandFacet(ctx, "event", platformStandRepo.Filter{Search: "no-such-event-name"})
	require.NoError(t, err)
	require.Empty(t, byEvent, "search narrows every facet")
	byEvent, err = repo.StandFacet(ctx, "event", platformStandRepo.Filter{EventIDs: []uuid.UUID{uuid.Must(uuid.NewV7())}})
	require.NoError(t, err)
	require.EqualValues(t, 1, byEvent[f.event.String()], "the event facet ignores the event filter")
}
