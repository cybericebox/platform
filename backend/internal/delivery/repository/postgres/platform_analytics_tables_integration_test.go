package postgres_test

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/platformAnalyticsRepo"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
)

// The people and event tables of the platform analytics search, sort and page on the server; the total follows the
// search, and a page of everything (the export) is not cut.
func TestPlatformAnalyticsTables_SearchSortAndPage(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	repo := platformAnalyticsRepo.New(db.Queries)
	f := anSeed(t, db, "pat")
	second := mustSeedUser(t, db, "pat-second@test.test")
	rtExec(
		t,
		db,
		`INSERT INTO event_participants (event_id, user_id, status, created_at) VALUES ($1, $2, 2, $3)`,
		f.event,
		second,
		anStart,
	)
	anAttempt(t, db, f, f.team, f.teamChallenge, true, anStart.Add(time.Minute))
	rtExec(
		t,
		db,
		`INSERT INTO team_challenge_solves (team_challenge_id, solved_at) VALUES ($1, $2)`,
		f.teamChallenge,
		anStart.Add(time.Minute),
	)

	all, total, err := repo.UsersPeoplePage(
		ctx,
		platformAnalyticsRepo.TableQuery{SortBy: "email", SortDir: "asc", Limit: 2147483647},
	)
	require.NoError(t, err)
	require.EqualValues(t, 2, total)
	require.Len(t, all, 2)
	require.Equal(t, "pat-member@test.test", all[0].Email)
	require.EqualValues(t, 1, all[0].Solves)

	bySolves, _, err := repo.UsersPeoplePage(
		ctx,
		platformAnalyticsRepo.TableQuery{SortBy: "solves", SortDir: "desc", Limit: 2147483647},
	)
	require.NoError(t, err)
	require.Equal(t, all[0].ID, bySolves[0].ID)

	page, total, err := repo.UsersPeoplePage(
		ctx,
		platformAnalyticsRepo.TableQuery{SortBy: "email", SortDir: "desc", Limit: 1, Offset: 1},
	)
	require.NoError(t, err)
	require.EqualValues(t, 2, total, "the total is the whole list, not the page")
	require.Len(t, page, 1)
	require.Equal(t, "pat-member@test.test", page[0].Email)

	found, total, err := repo.UsersPeoplePage(
		ctx,
		platformAnalyticsRepo.TableQuery{Search: "second", Limit: 10},
	)
	require.NoError(t, err)
	require.EqualValues(t, 1, total)
	require.Equal(t, second, found[0].ID)

	from, to := anStart.Add(-time.Hour), anStart.Add(24*time.Hour)
	events, total, err := repo.EventsPage(
		ctx,
		from,
		to,
		anStart.Add(time.Hour),
		platformAnalyticsRepo.TableQuery{SortBy: "participants", SortDir: "desc", Limit: 10},
	)
	require.NoError(t, err)
	require.EqualValues(t, 1, total)
	require.Len(t, events, 1)
	require.Equal(t, f.event, events[0].ID)
	require.EqualValues(t, 1, events[0].Solves)

	none, total, err := repo.EventsPage(
		ctx,
		from,
		to,
		anStart,
		platformAnalyticsRepo.TableQuery{Search: "no-such-event", Limit: 10},
	)
	require.NoError(t, err)
	require.Zero(t, total)
	require.Empty(t, none)

	// The role filter: a role held directly or through a group, several of them, and "user" for none.
	rtExec(t, db, `INSERT INTO access_grants (subject_id, role_key) VALUES ($1, 'support')`, second)
	group := uuid.Must(uuid.NewV7())
	rtExec(t, db, `INSERT INTO access_groups (id, name) VALUES ($1, 'pat-viewers')`, group)
	rtExec(t, db, `INSERT INTO access_group_members (group_id, user_id) VALUES ($1, $2)`, group, second)
	rtExec(t, db, `INSERT INTO access_grants (subject_type, subject_id, role_key) VALUES ('group', $1, 'admin_viewer')`, group)
	for name, c := range map[string]struct {
		roles []string
		want  int64
	}{
		"direct":        {[]string{"support"}, 1},
		"group":         {[]string{"admin_viewer"}, 1},
		"no role":       {[]string{"user"}, 1},
		"any of them":   {[]string{"user", "support"}, 2},
		"nobody holds":  {[]string{"sysadmin"}, 0},
		"nothing asked": {nil, 2},
	} {
		_, got, err := repo.UsersPeoplePage(ctx, platformAnalyticsRepo.TableQuery{Roles: c.roles, Limit: 10})
		require.NoError(t, err, name)
		require.Equal(t, c.want, got, name)
	}
	keys, err := repo.RoleKeys(ctx)
	require.NoError(t, err)
	require.Contains(t, keys, "support")

	// The status filter keeps the events in one of the statuses, and the total follows.
	at := anStart.Add(time.Hour)
	one, _, err := repo.EventsPage(ctx, from, to, at, platformAnalyticsRepo.TableQuery{Limit: 10})
	require.NoError(t, err)
	status := one[0].Status
	for name, c := range map[string]struct {
		statuses []int16
		want     int64
	}{
		"its status":     {[]int16{status}, 1},
		"one of several": {[]int16{status, 4}, 1},
		"another status": {[]int16{(status + 1) % 5}, 0},
	} {
		_, got, err := repo.EventsPage(ctx, from, to, at, platformAnalyticsRepo.TableQuery{Statuses: c.statuses, Limit: 10})
		require.NoError(t, err, name)
		require.Equal(t, c.want, got, name)
	}
}
