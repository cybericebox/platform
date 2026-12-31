package exerciseModel

import "time"

// MaxExpectedMinutes is the largest estimate an author can give for a module.
const MaxExpectedMinutes = 480

// RunLimit is how long a run of a module lasts, from the author's estimate of how long it takes: the estimate
// times the platform's factor (TestRunLeases.LimitFactor, tenths; zero: the default), rounded up to 5 minutes up to an hour and to 15 minutes above, at least 15 minutes and at most longest (the
// longest a laboratory may run; zero: no cap). No estimate gives zero: the platform's setting applies. The editor shows
// the same rule (exercises/src/lib/runLimit.ts).
func RunLimit(expectedMinutes, factor int, longest time.Duration) time.Duration {
	if expectedMinutes <= 0 {
		return 0
	}
	if factor <= 0 {
		factor = DefaultRunLimitFactor
	}
	minutes := (expectedMinutes*factor + 9) / 10
	step := 5
	if minutes > 60 {
		step = 15
	}
	limit := time.Duration(((minutes+step-1)/step)*step) * time.Minute
	limit = max(limit, 15*time.Minute)
	if longest > 0 && limit > longest {
		return longest
	}
	return limit
}
