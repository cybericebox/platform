package platformAnalytics

import (
	"context"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
)

// The number of fair play findings of an event goes to who may open the findings themselves (the addresses right of
// the platform); the answer holds counts only. The reports are cached for everybody, so the counts are put on a copy of
// the rows after the cache.

type fairplayStore interface {
	FairplayCounts(ctx context.Context, eventIDs []uuid.UUID) (map[uuid.UUID]int64, error)
}

// withFairPlay returns the rows with the counts, or as they are for who may not see them.
func (u *PlatformAnalyticsUseCase) withFairPlay(ctx context.Context, rows []EventRowView) ([]EventRowView, error) {
	store, ok := u.store.(fairplayStore)
	claims, signedIn := rbac.CurrentUserSessionFromContext(ctx)
	if !ok || !signedIn || len(rows) == 0 {
		return rows, nil
	}
	may, err := rights.Can(ctx, claims.UserID, rights.AuditAddresses, rights.All())
	if err != nil {
		return nil, fail(err, "Failed to check the right on fair play findings")
	}
	if !may {
		return rows, nil
	}
	ids := make([]uuid.UUID, 0, len(rows))
	for _, row := range rows {
		ids = append(ids, row.ID)
	}
	counts, err := store.FairplayCounts(ctx, ids)
	if err != nil {
		return nil, fail(err, "Failed to count the fair play findings")
	}
	out := make([]EventRowView, len(rows))
	for i, row := range rows {
		n := counts[row.ID]
		row.FairPlayFindings = &n
		out[i] = row
	}
	return out, nil
}
