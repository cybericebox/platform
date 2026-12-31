package platformAnalyticsRepo

import (
	"context"
	"time"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/postgres"
)

// CatalogQueries are the sqlc statements of the catalog section.
type CatalogQueries interface {
	GetPlatformAnalyticsCatalog(context.Context, postgres.GetPlatformAnalyticsCatalogParams) (postgres.GetPlatformAnalyticsCatalogRow, error)
}

// CatalogSummary is the catalog in numbers. The times and medians are nil when there is nothing to measure.
type CatalogSummary struct {
	Published, Draft, Archived, NeverUsed                                    int64
	ActiveAuthors, PublishingAuthors, VersionsPublished, ModulesFirstPublish int64
	Waiting, Offered, Accepted, Returned, Declined, Withdrawn                int64
	WaitingOldestAt                                                          *time.Time
	WaitingMedianSeconds, DecisionMedianSeconds                              *int64
}

// CatalogSummary reads the state of the catalog at now and its work in [from, to).
func (r *Repository) CatalogSummary(ctx context.Context, from, to, now time.Time) (CatalogSummary, error) {
	row, err := r.q.GetPlatformAnalyticsCatalog(ctx, postgres.GetPlatformAnalyticsCatalogParams{FromAt: from, ToAt: to, Now: now})
	if err != nil {
		return CatalogSummary{}, err
	}
	out := CatalogSummary{
		Published: row.Published, Draft: row.Draft, Archived: row.Archived, NeverUsed: row.NeverUsed,
		ActiveAuthors: row.ActiveAuthors, PublishingAuthors: row.PublishingAuthors,
		VersionsPublished: row.VersionsPublished, ModulesFirstPublish: row.ModulesFirstPublished,
		Waiting: row.Waiting, Offered: row.Offered, Accepted: row.Accepted, Returned: row.Returned,
		Declined: row.Declined, Withdrawn: row.Withdrawn,
	}
	if row.Waiting > 0 {
		at := row.WaitingOldestAt
		out.WaitingOldestAt = &at
	}
	if row.WaitingMedianSecs >= 0 {
		secs := row.WaitingMedianSecs
		out.WaitingMedianSeconds = &secs
	}
	if row.DecisionMedianSecs >= 0 {
		secs := row.DecisionMedianSecs
		out.DecisionMedianSeconds = &secs
	}
	return out, nil
}
