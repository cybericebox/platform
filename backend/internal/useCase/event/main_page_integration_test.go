package event_test

import (
	"context"
	"testing"

	"github.com/stretchr/testify/require"

	eventContentModel "github.com/cybericebox/platform/backend/internal/model/eventContent"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// A public event is not opened to participants without a main page, and once open it cannot lose it.
func TestPublicEventNeedsAMainPage(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	missing := func() []string {
		f.run(t, `UPDATE events SET publish_held_at = now() WHERE id = $1`, f.eventID)
		view, err := f.uc.GetEventLifecycle(ctx, f.eventID)
		require.NoError(t, err)
		return view.PublishMissing
	}
	f.run(t, `UPDATE event_configs SET registration = 0, participation = 1 WHERE event_id = $1`, f.eventID)
	require.NotContains(t, missing(), event.MissingMainPage, "a closed event has no main page")
	f.run(t, `UPDATE event_configs SET registration = 2 WHERE event_id = $1`, f.eventID)
	require.Contains(t, missing(), event.MissingMainPage)

	f.run(t, `UPDATE events SET publish_held_at = NULL, landing_document = '{"blocks":[{"id":"01900000-0000-7000-8000-00000000aaaa","type":"rich_text","data":{}}]}'::jsonb WHERE id = $1`, f.eventID)
	require.ErrorIs(t, f.uc.UnpublishLanding(ctx, f.eventID), eventContentModel.ErrLandingRequired.Err())
	f.run(t, `UPDATE event_configs SET registration = 0 WHERE event_id = $1`, f.eventID)
	require.NoError(t, f.uc.UnpublishLanding(ctx, f.eventID))
}
