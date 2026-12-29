package event_test

import (
	"context"
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	eventModel "github.com/cybericebox/platform/backend/internal/model/event"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
)

// A publication by schedule waits while something required is missing and happens by itself once that is fixed.
func TestPublicationWaitsForWhatIsMissing(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	at := func(publish time.Duration) {
		now := time.Now()
		f.run(t, `UPDATE events SET lifecycle_configured = true, archive_at = NULL, available_from = $2, publish_at = $3, start_at = $4, finish_at = $5, withdraw_at = $5 WHERE id = $1`,
			f.eventID, now.Add(-time.Hour), now.Add(publish), now.Add(24*time.Hour), now.Add(48*time.Hour))
	}
	held := func() int {
		return f.count(t, `SELECT count(*) FROM events WHERE id = $1 AND publish_held_at IS NOT NULL`, f.eventID)
	}
	view := func() event.EventLifecycleView {
		got, err := f.uc.GetEventLifecycle(ctx, f.eventID)
		require.NoError(t, err)
		return got
	}

	f.run(t, `UPDATE events SET landing_document = '{"blocks":[]}'::jsonb WHERE id = $1`, f.eventID)
	at(time.Hour)
	require.NoError(t, f.uc.RunEventMailNotices(ctx))
	require.Zero(t, held(), "a publication further ahead is looked at when it comes near")

	at(time.Minute)
	require.NoError(t, f.uc.RunEventMailNotices(ctx))
	require.Equal(t, 1, held())
	at(-time.Minute)
	got := view()
	require.True(t, got.PublishHeld)
	require.Contains(t, got.PublishMissing, event.MissingModuleLabs)
	require.NotContains(t, got.PublishMissing, "main_page", "the main page is optional")
	require.Equal(t, eventModel.LifecycleNotPublished, got.Status, "the moment has passed and the event is not published")
	require.NoError(t, f.uc.RunEventMailNotices(ctx))
	require.Equal(t, 1, held(), "still missing")

	// Everything required is put right: the next pass releases the publication.
	f.run(t, `UPDATE events SET landing_document = '{"blocks":[{"id":"01900000-0000-7000-8000-000000000001","type":"divider"}]}'::jsonb WHERE id = $1`, f.eventID)
	f.run(t, `UPDATE events SET infrastructure_allowed = true WHERE id = $1`, f.eventID)
	f.run(t, `UPDATE event_configs SET participation = 1 WHERE event_id = $1`, f.eventID)
	f.run(t, `UPDATE event_exercises SET open_mode = 0, open_at = NULL WHERE event_id = $1`, f.eventID)
	f.run(t, `UPDATE event_challenges SET published = true WHERE event_exercise_id IN (SELECT id FROM event_exercises WHERE event_id = $1)`, f.eventID)
	require.NoError(t, f.uc.RunEventMailNotices(ctx))
	require.Zero(t, held(), "%v", view().PublishMissing)
	require.Equal(t, eventModel.LifecyclePublished, view().Status)

	// A published event is never held again, whatever goes missing later.
	f.run(t, `UPDATE events SET infrastructure_allowed = false WHERE id = $1`, f.eventID)
	require.NoError(t, f.uc.RunEventMailNotices(ctx))
	require.Zero(t, held())

	// Taking the main page off the site keeps it as the draft; a repeat changes nothing.
	f.run(t, `UPDATE events SET landing_draft = NULL, landing_document = '{"blocks":[{"id":"01900000-0000-7000-8000-000000000001","type":"divider"}]}'::jsonb WHERE id = $1`, f.eventID)
	require.NoError(t, f.uc.UnpublishLanding(ctx, f.eventID))
	require.NoError(t, f.uc.UnpublishLanding(ctx, f.eventID))
	require.Equal(t, 1, f.count(t, `SELECT count(*) FROM events WHERE id = $1 AND jsonb_array_length(landing_document -> 'blocks') = 0 AND jsonb_array_length(landing_draft -> 'blocks') = 1`, f.eventID))
	require.Equal(t, 1, f.journalled(t, "pages.landing_unpublished"))
}

// Nobody is asked to agree with a page that says nothing: the publication waits until it has a text.
func TestPublicationWaitsForTheTextOfAnAgreement(t *testing.T) {
	f := newFlagAttemptFixture(t)
	ctx := context.Background()
	missing := func() []string {
		now := time.Now()
		f.run(t, `UPDATE events SET lifecycle_configured = true, archive_at = NULL, available_from = $2, publish_at = $3, start_at = $4, finish_at = $5, withdraw_at = $5, publish_held_at = now() WHERE id = $1`,
			f.eventID, now.Add(-time.Hour), now.Add(-time.Minute), now.Add(24*time.Hour), now.Add(48*time.Hour))
		view, err := f.uc.GetEventLifecycle(ctx, f.eventID)
		require.NoError(t, err)
		return view.PublishMissing
	}
	f.run(t, `INSERT INTO event_pages (id, event_id, slug, title, document, visibility, navigation, navigation_order, created_at, updated_at, published_at)
		VALUES (gen_random_uuid(), $1, 'agree', 'Agree', '{"blocks":[]}'::jsonb, 0, 0, 0, now(), now(), now())`, f.eventID)
	require.NotContains(t, missing(), event.MissingAgreementText, "an empty page that asks nothing is fine")
	f.run(t, `INSERT INTO event_page_gates (page_id, event_id, blocks, version, updated_at)
		SELECT id, event_id, '["challenge.view"]'::jsonb, 1, now() FROM event_pages WHERE event_id = $1 AND slug = 'agree'`, f.eventID)
	require.Contains(t, missing(), event.MissingAgreementText)
	f.run(t, `UPDATE event_pages SET document = '{"blocks":[{"id":"01900000-0000-7000-8000-000000000001","type":"divider"}]}'::jsonb WHERE event_id = $1 AND slug = 'agree'`, f.eventID)
	require.NotContains(t, missing(), event.MissingAgreementText)
}
