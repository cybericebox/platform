package postgres_test

import (
	"context"
	"testing"
	"time"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/platformAnalyticsRepo"
	"github.com/cybericebox/platform/backend/internal/testhelpers"
)

// The catalog summary counts the modules by state and the waiting offers as of now, and the authors, publications and
// decisions of the period. A module of an event is not of the catalog.
func TestPlatformAnalytics_CatalogSummary(t *testing.T) {
	db := testhelpers.SetupTestDB(t)
	ctx := context.Background()
	repo := platformAnalyticsRepo.New(db.Queries)

	now := time.Date(2026, 9, 29, 12, 0, 0, 0, time.UTC)
	from, to := now.AddDate(0, 0, -7), now.AddDate(0, 0, 1)
	old := now.AddDate(0, -2, 0)

	f := anSeed(t, db, "pacatalog") // one event with a module in it
	before, err := repo.CatalogSummary(ctx, from, to, now)
	if err != nil {
		t.Fatal(err)
	}

	author := f.user
	module := func(name string, scope int, event any, archived any) uuid.UUID {
		id := uuid.Must(uuid.NewV7())
		rtExec(t, db, `INSERT INTO exercises (id, name, created_at, updated_at, scope, owner_event_id, archived_at)
VALUES ($1, $2, $3, $3, $4, $5, $6)`, id, name, old, scope, event, archived)
		return id
	}
	version := func(exercise uuid.UUID, status string, created time.Time, publishedAt any) {
		rtExec(t, db, `INSERT INTO exercise_versions (id, exercise_id, status, variants, created_at, updated_at, created_by, published_at, name, description, tags)
VALUES ($1, $2, $3, '[]', $4, $4, $5, $6, 'n', '', ARRAY[]::text[])`, uuid.Must(uuid.NewV7()), exercise, status, created, author, publishedAt)
	}
	publish := func(exercise uuid.UUID) {
		rtExec(t, db, `UPDATE exercises SET published_version_id = (SELECT id FROM exercise_versions WHERE exercise_id = $1 AND status = 'published') WHERE id = $1`, exercise)
	}

	// Published in the period for the first time, never taken into an event.
	fresh := module("fresh", 0, nil, nil)
	version(fresh, "published", now.Add(-48*time.Hour), now.Add(-24*time.Hour))
	publish(fresh)
	// Published long ago and again in the period: a publication, not a new module.
	grown := module("grown", 0, nil, nil)
	version(grown, "unpublished", old, old)
	version(grown, "published", now.Add(-48*time.Hour), now.Add(-time.Hour))
	publish(grown)
	draft := module("draft", 0, nil, nil)
	version(draft, "draft", old, nil)
	module("gone", 0, nil, old)
	owned := module("owned", 1, f.event, nil)
	version(owned, "draft", now.Add(-time.Hour), nil)

	offer := func(exercise uuid.UUID, status int, proposed time.Time, decided any) {
		rtExec(t, db, `INSERT INTO exercise_proposals (id, exercise_id, status, note, proposed_at, decided_at)
VALUES ($1, $2, $3, '', $4, $5)`, uuid.Must(uuid.NewV7()), exercise, status, proposed, decided)
	}
	offer(fresh, 0, now.Add(-2*time.Hour), nil)
	offer(grown, 0, now.Add(-4*time.Hour), nil)
	offer(grown, 1, now.Add(-10*time.Hour), now.Add(-9*time.Hour))
	offer(grown, 2, now.Add(-10*time.Hour), now.Add(-7*time.Hour))
	offer(grown, 3, old, old) // decided before the period
	offer(grown, 4, now.Add(-time.Hour), now)

	got, err := repo.CatalogSummary(ctx, from, to, now)
	if err != nil {
		t.Fatal(err)
	}
	delta := func(name string, a, b, want int64) {
		if a-b != want {
			t.Errorf("%s: +%d, want +%d", name, a-b, want)
		}
	}
	delta("published", got.Published, before.Published, 2)
	delta("draft", got.Draft, before.Draft, 1)
	delta("archived", got.Archived, before.Archived, 1)
	delta("never used", got.NeverUsed, before.NeverUsed, 2)
	delta("versions published", got.VersionsPublished, before.VersionsPublished, 2)
	delta("first published", got.ModulesFirstPublish, before.ModulesFirstPublish, 1)
	delta("waiting", got.Waiting, before.Waiting, 2)
	delta("offered", got.Offered, before.Offered, 5)
	delta("accepted", got.Accepted, before.Accepted, 1)
	delta("declined", got.Declined, before.Declined, 1)
	delta("returned", got.Returned, before.Returned, 0)
	delta("withdrawn", got.Withdrawn, before.Withdrawn, 1)
	if got.ActiveAuthors < 1 || got.PublishingAuthors < 1 {
		t.Errorf("authors = %d/%d", got.ActiveAuthors, got.PublishingAuthors)
	}
	if got.WaitingOldestAt == nil || !got.WaitingOldestAt.Equal(now.Add(-4*time.Hour)) ||
		got.WaitingMedianSeconds == nil || *got.WaitingMedianSeconds != 3*3600 {
		t.Errorf("waiting = %v, %v", got.WaitingOldestAt, got.WaitingMedianSeconds)
	}
	if got.DecisionMedianSeconds == nil || *got.DecisionMedianSeconds != 2*3600 {
		t.Errorf("decision median = %v", got.DecisionMedianSeconds)
	}
}
