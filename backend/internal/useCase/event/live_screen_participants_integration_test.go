package event_test

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	eventConfigModel "github.com/cybericebox/platform/backend/internal/model/eventConfig"
	eventContentModel "github.com/cybericebox/platform/backend/internal/model/eventContent"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// A guest and a participant read the screen marked for them, and a screen without the mark only through a results block
// of a published page they may see.
func TestParticipantsReadOnlyTheMarkedScreenOrABlockOfAPage(t *testing.T) {
	uc, db, eventID, _ := liveScreensFixture(t, "marked")
	ctx := context.Background()
	exec := func(query string, args ...any) {
		t.Helper()
		_, err := db.Pool.Exec(ctx, query, args...)
		require.NoError(t, err, query)
	}
	exec(`UPDATE event_configs SET scoreboard_visibility = $2 WHERE event_id = $1`, eventID, int16(eventConfigModel.VisibilityPublic))
	exec(`UPDATE events SET lifecycle_configured = true, publish_at = $2, available_from = $3, start_at = $3, finish_at = $4, withdraw_at = $5 WHERE id = $1`,
		eventID, time.Now().Add(-48*time.Hour), time.Now().Add(-24*time.Hour), time.Now().Add(time.Hour), time.Now().Add(2*time.Hour))

	screens, err := uc.ListLiveScreens(ctx, eventID, false)
	require.NoError(t, err)
	first, standard := screens[0], screens[1]

	// The results page draws the standard screen, with the layout the built-in page had.
	page, err := uc.ResultsPageScreen(ctx, eventID, event.ResultsAccess{})
	require.NoError(t, err)
	require.Equal(t, standard.ID, page.ScreenID)
	got, err := json.Marshal(page.Layout)
	require.NoError(t, err)
	want, err := json.Marshal(eventContentModel.BuiltinResultsLayout(true, int(eventConfigModel.ResultsChartTeams)))
	require.NoError(t, err)
	require.JSONEq(t, string(want), string(got))
	require.NoError(t, page.Layout.Validate())

	// The mark moves: the page draws the other screen.
	_, err = uc.ShowLiveScreenToParticipants(ctx, eventID, first.ID)
	require.NoError(t, err)
	page, err = uc.ResultsPageScreen(ctx, eventID, event.ResultsAccess{})
	require.NoError(t, err)
	require.Equal(t, first.ID, page.ScreenID)

	// «Who sees the results» still rules the marked screen.
	visibility := func(v eventConfigModel.Visibility) {
		t.Helper()
		_, err := uc.UpdateResultsSettings(ctx, eventID, v, eventConfigModel.DefaultResultsSettings(), uuid.Nil)
		require.NoError(t, err)
	}
	visibility(eventConfigModel.VisibilityHidden)
	_, err = uc.ResultsPageScreen(ctx, eventID, event.ResultsAccess{})
	require.Error(t, err, "a hidden table shows no screen")
	visibility(eventConfigModel.VisibilityPublic)

	// The hall view is the organizers', and the database keeps a marked screen.
	_, err = uc.GetResultsSnapshot(ctx, eventID, event.ResultsAccess{}, true)
	require.ErrorIs(t, err, eventConfigModel.ErrResultsLiveScreenManagersOnly.Err())
	_, err = db.Pool.Exec(ctx, `UPDATE event_live_screens SET shown_to_participants = false WHERE event_id = $1`, eventID)
	require.Error(t, err, "an event without a marked screen")
	_, err = db.Pool.Exec(ctx, `UPDATE event_live_screens SET shown_to_participants = true WHERE event_id = $1`, eventID)
	require.Error(t, err, "two marked screens")

	// A screen without the mark: not reachable by an address of a page that does not show it.
	ref := event.ResultsBlockRef{Slug: "final", BlockID: "res"}
	_, err = uc.ResultsBlockScreen(ctx, eventID, ref, event.ResultsAccess{Block: &ref})
	require.True(t, errors.Is(err, eventContentModel.ErrPageNotFound.Err()), "no page: %v", err)
	document := fmt.Sprintf(`{"blocks":[{"id":"res","type":"results","screenId":%q}]}`, standard.ID.String())
	exec(`INSERT INTO event_pages (id, event_id, slug, title, document, visibility, navigation, navigation_order, created_at, updated_at, published_at)
		VALUES ($1, $2, 'final', 'Final', $3::jsonb, $4, 0, 0, now(), now(), now())`, uuid.Must(uuid.NewV7()), eventID, document, int16(eventContentModel.PageVisibilityManager))
	_, err = uc.ResultsBlockScreen(ctx, eventID, ref, event.ResultsAccess{Block: &ref})
	require.True(t, errors.Is(err, eventContentModel.ErrPageNotFound.Err()), "a page the reader may not see: %v", err)

	exec(`UPDATE event_pages SET visibility = $2 WHERE event_id = $1 AND slug = 'final'`, eventID, int16(eventContentModel.PageVisibilityPublic))
	view, err := uc.ResultsBlockScreen(ctx, eventID, ref, event.ResultsAccess{Block: &ref})
	require.NoError(t, err)
	require.Equal(t, standard.ID, view.ScreenID)
}
