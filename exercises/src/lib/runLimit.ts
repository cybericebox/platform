/** The factor of the platform settings while it is not saved or not read, in tenths (1.5). */
const DEFAULT_FACTOR = 15

/** The largest estimate an author can give for a module, in minutes. */
export const MAX_EXPECTED_MINUTES = 480

/**
 * The minutes a run of a module lasts, from the author's estimate: the estimate times the platform's `factor` (tenths),
 * rounded up to 5 minutes up to an hour and to 15 above, at least 15 and at most `max` (0: no cap); 0 without an estimate. The rule is the
 * server's (backend/internal/model/exercise/run_limit.go); this copy tells the author the result while typing.
 */
export function runLimit(expected: number, max = 0, factor = DEFAULT_FACTOR): number {
  if (expected <= 0) return 0
  const raw = Math.ceil((expected * (factor > 0 ? factor : DEFAULT_FACTOR)) / 10)
  const step = raw > 60 ? 15 : 5
  const limit = Math.max(Math.ceil(raw / step) * step, 15)
  return max > 0 ? Math.min(limit, max) : limit
}
