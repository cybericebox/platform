package eventAnalytics

import (
	"context"
	"fmt"
	"math"
	"time"

	"github.com/gofrs/uuid"

	eventAnalyticsModel "github.com/cybericebox/platform/backend/internal/model/eventAnalytics"
)

// NoWorkReader reads the solves without work for the case engine, by the same rule the Integrity report shows.
type NoWorkReader struct {
	store   IntegrityStore
	traffic LabTraffic
}

// NewNoWorkReader needs the integrity facts and the lab traffic; without the latter no stand task is judged.
func NewNoWorkReader(store IntegrityStore, traffic LabTraffic) *NoWorkReader {
	return &NoWorkReader{store: store, traffic: traffic}
}

// SolvesWithoutWork returns the solves without work of the event and those that cannot be judged now.
func (r *NoWorkReader) SolvesWithoutWork(ctx context.Context, eventID uuid.UUID, now time.Time) ([]eventAnalyticsModel.NoWorkSolve, []eventAnalyticsModel.NoWorkSolve, error) {
	facts, err := r.store.IntegrityFacts(ctx, eventID)
	if err != nil {
		return nil, nil, fmt.Errorf("integrity facts: %w", err)
	}
	askLabs(ctx, r.traffic, eventID, &facts, math.MaxInt)
	found, unjudged := eventAnalyticsModel.SolvesWithoutWork(facts, now)
	return found, unjudged, nil
}
