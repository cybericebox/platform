package assistant

import "time"

type (
	// ModelUsageKey is what the use of the models is summed by. Day is a UTC midnight; Endpoint is the address of the
	// model server, "" when it is not known; RoleKey "" is the model of the setting, for no single role.
	ModelUsageKey struct {
		Day                      time.Time
		Endpoint, RoleKey, Model string
	}

	// ModelUsage are the sums of one key. InputTokens holds CachedInputTokens too. Cost is what the servers said, in
	// their own unit, of CostedCalls calls; the Unpriced tokens are those of the calls they said no cost of.
	ModelUsage struct {
		Calls, FailedCalls, CallsWithoutTokens                               int64
		InputTokens, CachedInputTokens, OutputTokens                         int64
		Cost                                                                 float64
		CostedCalls                                                          int64
		UnpricedInputTokens, UnpricedCachedInputTokens, UnpricedOutputTokens int64
	}

	// ModelUsageMark says how far the events of one brain are read.
	ModelUsageMark struct {
		Source, Mark string
		ReadAt       time.Time
	}

	// ModelUsageBatch is what one read of events adds, and the days it lost events of.
	ModelUsageBatch struct {
		Usage map[ModelUsageKey]ModelUsage
		Gaps  []time.Time
	}

	// ModelUsageRow is the sum of a period for one address, role and model.
	ModelUsageRow struct {
		Endpoint, RoleKey, Model string
		ModelUsage
	}
)
