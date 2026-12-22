package event

import "time"

// SetResultsCacheClock lets tests move the results cache's clock.
func SetResultsCacheClock(u *EventUseCase, now func() time.Time) { u.resultsCache.now = now }

// InvalidateLiveScreenTokens is what a revoked link does to the set of working links.
func InvalidateLiveScreenTokens(u *EventUseCase) { u.liveScreenTokens.invalidate() }
