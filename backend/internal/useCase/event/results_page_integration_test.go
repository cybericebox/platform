package event_test

import (
	"context"
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/rightsRepo"

	eventContentModel "github.com/cybericebox/platform/backend/internal/model/eventContent"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// ownResultsPage publishes a page with a results block.
func (f *flagAttemptFixture) ownResultsPage(t *testing.T, visibility int16) {
	t.Helper()
	_, err := f.db.Pool.Exec(context.Background(), `INSERT INTO event_pages (id, event_id, slug, title, document, visibility, published_at, created_at, updated_at)
		VALUES (gen_random_uuid(), $1, 'final', 'Final', '{"blocks":[{"id":"r","type":"results","screenId":"00000000-0000-4000-8000-000000000001"}]}', $2, now(), now(), now())`, f.eventID, visibility)
	require.NoError(t, err)
}

// The built-in results page follows «Перегляд результатів» for every reader, before the start, during the freeze and
// after the finish, and is off while the event has its own results page.
func TestResultsPage_WhoReadsTheBuiltInPage(t *testing.T) {
	const hidden, participants, everybody = 0, 1, 2
	ctx := context.Background()
	for _, moment := range []struct {
		name          string
		start, finish time.Duration
	}{
		{"before the start", time.Hour, 2 * time.Hour},
		{"frozen", -time.Hour, 5 * time.Minute},
		{"finished", -2 * time.Hour, -time.Hour},
	} {
		t.Run(moment.name, func(t *testing.T) {
			f := newFlagAttemptFixture(t)
			ctx := rights.WithChecker(ctx, rights.NewChecker(rightsRepo.New(f.db.Queries), rights.FactorsOff, nil))
			f.shiftLifecycle(t, moment.start, moment.finish)
			f.exec(t, `UPDATE event_configs SET results_freeze_enabled = true, results_freeze_minutes = 30, results_freeze_end_mode = 'at_finish' WHERE event_id = $1`)
			guest := event.ResultsAccess{Role: rbac.RolePublic}
			participant := event.ResultsAccess{UserID: &f.captainID, Role: rbac.RoleUser}
			staff := event.ResultsAccess{UserID: &f.ownerID, Role: rbac.RoleUser}
			for visibility, readers := range map[int][3]bool{hidden: {false, false, true}, participants: {false, true, true}, everybody: {true, true, true}} {
				_, err := f.db.Pool.Exec(ctx, `UPDATE event_configs SET scoreboard_visibility = $2 WHERE event_id = $1`, f.eventID, visibility)
				require.NoError(t, err)
				uc := f.freshResults(t)
				for i, access := range []event.ResultsAccess{guest, participant, staff} {
					snapshot, snapErr := uc.GetResultsSnapshot(ctx, f.eventID, access, false)
					_, screenErr := uc.ResultsPageScreen(ctx, f.eventID, access)
					if !readers[i] {
						require.Error(t, snapErr, "visibility %d reader %d", visibility, i)
						require.Error(t, screenErr, "visibility %d reader %d", visibility, i)
						continue
					}
					require.NoError(t, snapErr, "visibility %d reader %d", visibility, i)
					require.NoError(t, screenErr, "visibility %d reader %d", visibility, i)
					require.Equal(t, moment.name == "frozen" && i < 2, snapshot.Freeze.Applied, "visibility %d reader %d", visibility, i)
				}
			}
		})
	}
}

func TestResultsPage_AnOwnPageReplacesTheBuiltInOne(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	f.exec(t, `UPDATE event_configs SET scoreboard_visibility = 2 WHERE event_id = $1`)
	info, err := f.uc.GetEventInfo(ctx, f.eventID)
	require.NoError(t, err)
	require.Equal(t, event.ResultsPageChoice{}, info.ResultsPage)

	f.ownResultsPage(t, int16(eventContentModel.PageVisibilityParticipant))
	uc := f.freshResults(t)
	// whoever may not open the page gets neither it nor the built-in one
	for _, access := range []event.ResultsAccess{{Role: rbac.RolePublic}, {UserID: &f.captainID, Role: rbac.RoleUser}} {
		_, err = uc.GetResultsSnapshot(ctx, f.eventID, access, false)
		require.ErrorIs(t, err, eventContentModel.ErrPageNotFound.Err())
		_, err = uc.ResultsPageScreen(ctx, f.eventID, access)
		require.ErrorIs(t, err, eventContentModel.ErrPageNotFound.Err())
	}
	info, err = uc.GetEventInfo(ctx, f.eventID)
	require.NoError(t, err)
	require.Equal(t, event.ResultsPageChoice{Own: true}, info.ResultsPage)
	own, err := uc.GetApprovedParticipantInfo(ctx, f.eventID, f.captainID)
	require.NoError(t, err)
	require.Equal(t, event.ResultsPageChoice{Own: true, Slug: "final"}, own.ResultsPage)
}

// freshResults is a use case with empty results caches, to read what was just written.
func (f *flagAttemptFixture) freshResults(t *testing.T) *event.EventUseCase {
	t.Helper()
	return event.NewEventUseCase(event.Dependencies{
		Repo: f.db.Queries, UoW: postgres.NewUnitOfWorker[event.IRepository](postgres.NewUoWFactory(f.db.Pool)),
		SignalPublishers: event.NewOutboxSignalPublisherFactory(time.Now),
	})
}
