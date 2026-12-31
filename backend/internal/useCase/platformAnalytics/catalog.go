package platformAnalytics

import (
	"context"
	"time"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/platformAnalyticsRepo"
	platformAnalyticsModel "github.com/cybericebox/platform/backend/internal/model/platformAnalytics"
)

// CatalogStore is the read port of the catalog section.
type CatalogStore interface {
	CatalogSummary(ctx context.Context, from, to, now time.Time) (platformAnalyticsRepo.CatalogSummary, error)
}

// CatalogView is the catalog summary: counts only, no module and no person is named.
type CatalogView struct {
	Period  platformAnalyticsModel.Period
	Summary platformAnalyticsRepo.CatalogSummary
}

// GetCatalog is the "Catalog summary" report: the modules by state and the waiting offers as of now; authors,
// publications and decisions on offers in the period.
func (u *PlatformAnalyticsUseCase) GetCatalog(ctx context.Context, from, to *time.Time) (CatalogView, error) {
	period, err := u.period(from, to)
	if err != nil {
		return CatalogView{}, err
	}
	return cached(ctx, u, "catalog:"+period.Key(), func(ctx context.Context) (CatalogView, error) {
		summary, err := u.store.CatalogSummary(ctx, period.From, period.To, u.now())
		if err != nil {
			return CatalogView{}, fail(err, "Failed to read the catalog summary")
		}
		return CatalogView{Period: period, Summary: summary}, nil
	})
}
