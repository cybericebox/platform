"use client"

import { useCallback, useEffect, useState } from "react"
import { getBrainUsage, type BrainUsage as Usage } from "@/api/brain"
import { ApiError } from "@/api/client"
import { AnalyticsBlock } from "@/components/analytics/AnalyticsBlock"
import { KpiTile } from "@/components/analytics/KpiTile"
import { periodRange } from "@/components/analytics/period"
import { LoadError } from "@/components/ui/load-error"
import { localizedError } from "@/i18n/apiError"
import { useT } from "@/i18n/useT"
import { formatListDateTime, formatNumber } from "@/lib/locale"
import { useCachedState } from "@/lib/pageCache"
import { ModelUse } from "./ModelUse"

/** Why a save failed, by the code the server counted it under. */
const reason = (code: number) => localizedError(new ApiError(400, null, undefined, undefined, code))

/** What the platform itself counted over 30 days. */
export function BrainUsage() {
  const t = useT()
  const [data, setData] = useCachedState<Usage | null>("brain-usage", null)
  const [error, setError] = useState<{ cause: unknown } | null>(null)
  const load = useCallback(async () => {
    const { from, to } = periodRange("30d")
    try { setData(await getBrainUsage(from!, to!)); setError(null) } catch (cause) { setError({ cause }) }
  }, [setData])
  useEffect(() => { queueMicrotask(() => void load()) }, [load])
  const failures = data?.NotSaved ?? []
  const loading = !data && !error
  const value = (count: number | undefined) => (count === undefined ? undefined : formatNumber(count))

  return <AnalyticsBlock title={t("admin.brain.usage.title")}>
    {error && !data ? <LoadError compact message={t("admin.brain.usage.loadError")} error={error.cause} onRetry={() => void load()} /> : <>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <KpiTile label={t("admin.brain.usage.chats")} loading={loading} value={value(data?.NewChats)}
          sub={data?.ChatsSince ? t("admin.brain.usage.since", { date: formatListDateTime(data.ChatsSince) }) : undefined} />
        <KpiTile label={t("admin.brain.usage.saved")} loading={loading} value={value(data?.Saved)}
          sub={data ? t("admin.brain.usage.authors", { count: formatNumber(data.Authors) }) : undefined} />
        <KpiTile label={t("admin.brain.usage.notSaved")} loading={loading} value={value(data ? failures.reduce((sum, one) => sum + one.Count, 0) : undefined)}
          sub={failures.length > 0 ? <span className="grid min-w-0 gap-0.5">{failures.map((one) => <span key={one.Code} className="break-words">{reason(one.Code)}: {formatNumber(one.Count)}</span>)}</span> : undefined} />
      </div>
      {data?.Models && <ModelUse use={data.Models} />}
    </>}
  </AnalyticsBlock>
}
