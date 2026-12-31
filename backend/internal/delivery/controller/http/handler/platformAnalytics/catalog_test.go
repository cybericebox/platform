package platformAnalytics

import (
	"encoding/json"
	"net/http"
	"testing"

	"github.com/cybericebox/platform/backend/internal/delivery/repository/platformAnalyticsRepo"
	platformAnalyticsUseCase "github.com/cybericebox/platform/backend/internal/useCase/platformAnalytics"
)

func TestCatalogSummaryResponse(t *testing.T) {
	wait := int64(3600)
	uc := &catalogUseCase{catalog: platformAnalyticsUseCase.CatalogView{Summary: platformAnalyticsRepo.CatalogSummary{
		Published: 5, Draft: 3, Archived: 2, NeverUsed: 4, ActiveAuthors: 2, Waiting: 1, WaitingMedianSeconds: &wait, Accepted: 6,
	}}}
	w := serveCatalog(t, uc, &catalogProt{}, "/api/analytics/catalog")
	if w.Code != http.StatusOK || uc.calls != 1 {
		t.Fatalf("status = %d, calls = %d: %s", w.Code, uc.calls, w.Body)
	}
	var body struct {
		Data catalogResponse `json:"data"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	got := body.Data
	if got.Modules.Total != 10 || got.Modules.NeverUsed != 4 || got.Authors.Active != 2 || got.Proposals.Accepted != 6 ||
		got.Proposals.MedianWaitingSeconds == nil || *got.Proposals.MedianWaitingSeconds != 3600 ||
		got.Proposals.MedianDecisionSeconds != nil || got.Proposals.OldestWaitingSince != nil {
		t.Fatalf("response = %+v", got)
	}
}
