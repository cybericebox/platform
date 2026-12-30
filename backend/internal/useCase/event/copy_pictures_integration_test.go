package event_test

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"
	"github.com/stretchr/testify/require"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
	"github.com/cybericebox/platform/backend/internal/delivery/repository/userRepo"
	mediaModel "github.com/cybericebox/platform/backend/internal/model/media"
	userModel "github.com/cybericebox/platform/backend/internal/model/user"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
	"github.com/cybericebox/platform/backend/internal/useCase/event"
	mediaUseCase "github.com/cybericebox/platform/backend/internal/useCase/media"
)

// A copy shows its own pictures: every address under the source event moves to the new one, and the new event holds its
// own reference to each file, so the pictures stay when the source goes.
func TestCopyingAnEventTakesItsPictures(t *testing.T) {
	f := newStandFixture(t)
	ctx := context.Background()
	exec := func(query string, args ...any) {
		t.Helper()
		_, err := f.db.Pool.Exec(ctx, query, args...)
		require.NoError(t, err, query)
	}
	uc := event.NewEventUseCase(event.Dependencies{
		Repo: f.db.Queries, UoW: postgres.NewUnitOfWorker[event.IRepository](postgres.NewUoWFactory(f.db.Pool)),
		SignalPublishers: event.NewOutboxSignalPublisherFactory(time.Now),
		BrandMedia:       mediaUseCase.NewMediaUseCase(mediaUseCase.Dependencies{Repo: f.db.Queries}),
	})
	file := uuid.Must(uuid.NewV7())
	_, err := f.db.Queries.CreateFile(ctx, postgres.CreateFileParams{ID: file, Name: "picture", ContentType: "image/png", SizeBytes: 1, ContentHash: "hash-" + file.String(), CreatedAt: time.Now()})
	require.NoError(t, err)
	kinds := []string{mediaModel.RefTypeEventContentImage, mediaModel.RefTypeEventPreviewPicture}
	for _, kind := range kinds {
		exec(`INSERT INTO file_references (ref_type, ref_id, file_id) VALUES ($1, $2, $3)`, kind, f.eventID, file)
	}
	old := "/api/events/" + f.eventID.String()
	doc := `{"blocks":[{"id":"b","type":"banner","imageURL":"` + old + `/content-images/` + file.String() + `"}]}`
	exec(`UPDATE events SET landing_document = $2::jsonb, landing_draft = $2::jsonb WHERE id = $1`, f.eventID, doc)
	exec(`UPDATE event_configs SET preview_picture = $2, footer_signature = $3::jsonb WHERE event_id = $1`, f.eventID,
		"https://api.example.test"+old+"/preview-picture/"+file.String(), doc)
	exec(`INSERT INTO event_pages (id, event_id, slug, title, document, draft, visibility, navigation, navigation_order, created_at, updated_at)
		VALUES (gen_random_uuid(), $1, 'pictures', 'Pictures', $2::jsonb, $2::jsonb, 0, 0, 9, now(), now())`, f.eventID, doc)
	exec(`UPDATE event_live_screens SET layout_draft = $2::jsonb WHERE event_id = $1`, f.eventID, doc)

	// The modules are not what this test is about.
	exec(`UPDATE event_exercises SET status = 2 WHERE event_id = $1`, f.eventID)

	admin := uuid.Must(uuid.NewV7())
	_, err = userRepo.New(f.db.Queries).Create(ctx, userModel.NewIncompleteUser(admin, "admin@pictures.test", time.Now()))
	require.NoError(t, err)
	exec(`UPDATE users SET status = 'active' WHERE id = $1`, admin)
	testhelpers.GiveRole(t, f.db, admin, "admin")
	mustOrganise(t, f, admin)
	infra := false
	view, err := uc.CreateEvent(asPerson(f, ctx), event.CreateEventInput{Tag: "pictures", Name: "Pictures", AvailableFrom: time.Now(), CreatedBy: admin,
		InfrastructureAllowed: &infra, CopyFromEventID: f.eventID})
	require.NoError(t, err)

	// What the source no longer holds does not matter to the copy.
	exec(`DELETE FROM file_references WHERE ref_id = $1`, f.eventID)
	for _, kind := range kinds {
		require.Equal(t, 1, f.count(t, `SELECT count(*) FROM file_references WHERE ref_type = $1 AND ref_id = $2`, kind, view.ID), kind)
	}
	texts := `SELECT coalesce(landing_document::text, '') || coalesce(landing_draft::text, '') FROM events WHERE id = $1
		UNION ALL SELECT preview_picture || coalesce(footer_signature::text, '') FROM event_configs WHERE event_id = $1
		UNION ALL SELECT document::text || coalesce(draft::text, '') FROM event_pages WHERE event_id = $1 AND slug = 'pictures'
		UNION ALL SELECT coalesce(layout_draft::text, '') FROM event_live_screens WHERE event_id = $1`
	require.NotZero(t, f.count(t, `SELECT count(*) FROM (`+texts+`) t(v) WHERE v LIKE '%/api/events/' || $1::uuid::text || '/%'`, view.ID))
	require.Zero(t, f.count(t, `SELECT count(*) FROM (`+texts+`) t(v) WHERE v LIKE '%' || $2::uuid::text || '%' AND $1::uuid IS NOT NULL`, view.ID, f.eventID),
		"nothing still points at the source")
	require.Equal(t, 4, f.count(t, `SELECT count(DISTINCT n) FROM (
		SELECT 1 FROM events WHERE id = $1 AND landing_document::text LIKE '%' || $2::text || '%'
		UNION ALL SELECT 2 FROM event_configs WHERE event_id = $1 AND preview_picture LIKE '%' || $2::text || '%'
		UNION ALL SELECT 3 FROM event_pages WHERE event_id = $1 AND document::text LIKE '%' || $2::text || '%'
		UNION ALL SELECT 4 FROM event_live_screens WHERE event_id = $1 AND layout_draft::text LIKE '%' || $2::text || '%') t(n)`, view.ID, "/api/events/"+view.ID.String()+"/"))
}
