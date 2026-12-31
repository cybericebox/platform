"use client"

import { useT } from "@/i18n/useT"
import type { Stats } from "@/api/resourceCalendar"
import { AnalyticsBlock } from "@/components/analytics/AnalyticsBlock"
import { LoadError } from "@/components/ui/load-error"
import { ObservationFacts } from "./ObservationFacts"
import { BLOCK } from "./resourceView"

/** What the clusters say they hold right now, beside what the calendar reserves. */
export function ObservationBlock({ stats, error, onRetry }: { stats: Stats | null; error: unknown; onRetry: () => void }) {
  const t = useT()
  // Nothing reported, nothing drawn.
  if (!stats?.Observation && !error) return null
  return <AnalyticsBlock title={t("admin.resources.observation.title")}>
    <p className="mb-3 text-sm text-muted-foreground">{t("admin.resources.observation.about")}</p>
    {error != null && stats !== null && <LoadError compact message={t("admin.resources.stats.loadError")} error={error} onRetry={onRetry} />}
    {stats?.Observation ? <ObservationFacts observation={stats.Observation} stale={error != null} />
      : !stats && <LoadError className={BLOCK} message={t("admin.resources.stats.loadError")} error={error} onRetry={onRetry} />}
  </AnalyticsBlock>
}
