package platformAnalytics

import (
	"context"
	"testing"

	"github.com/gofrs/uuid"

	"github.com/cybericebox/platform/backend/internal/authz/rights"
	"github.com/cybericebox/platform/backend/internal/model/rbac"
)

type fairplayFake struct {
	Store
	asked int
}

func (f *fairplayFake) FairplayCounts(_ context.Context, ids []uuid.UUID) (map[uuid.UUID]int64, error) {
	f.asked++
	return map[uuid.UUID]int64{ids[0]: 3}, nil
}

type fullOrNothing bool

func (full fullOrNothing) Grants(context.Context, uuid.UUID) (rights.Grants, error) {
	if !full {
		return rights.Grants{}, nil
	}
	return rights.Grants{All: []rights.Grant{{Full: true}}}, nil
}

func TestFairPlayCountsGoOnlyToWhoMaySeeTheFindings(t *testing.T) {
	as := func(full bool) context.Context {
		ctx := rbac.ContextWithCurrentUserSession(context.Background(), rbac.Claims{UserID: uuid.Must(uuid.NewV4())})
		return rights.WithChecker(ctx, rights.NewChecker(fullOrNothing(full), rights.FactorsOff, nil))
	}
	rows := []EventRowView{{ID: uuid.Must(uuid.NewV4())}, {ID: uuid.Must(uuid.NewV4())}}
	store := &fairplayFake{}
	u := &PlatformAnalyticsUseCase{store: store}

	hidden, err := u.withFairPlay(as(false), rows)
	if err != nil || hidden[0].FairPlayFindings != nil || store.asked != 0 {
		t.Fatalf("without the right: %v %+v asked=%d", err, hidden, store.asked)
	}
	seen, err := u.withFairPlay(as(true), rows)
	if err != nil || seen[0].FairPlayFindings == nil || *seen[0].FairPlayFindings != 3 || *seen[1].FairPlayFindings != 0 {
		t.Fatalf("with the right: %v %+v", err, seen)
	}
	if rows[0].FairPlayFindings != nil {
		t.Fatal("the cached rows were changed")
	}
}
