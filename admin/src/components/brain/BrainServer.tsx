"use client"

import { useCallback, useEffect, useState } from "react"
import { getBrainState, type BrainState } from "@/api/brain"
import { AnalyticsBlock } from "@/components/analytics/AnalyticsBlock"
import { formatDuration } from "@/components/analytics/events/format"
import { LoadError } from "@/components/ui/load-error"
import { useT } from "@/i18n/useT"
import { formatBytes } from "@/lib/infrastructureMonitoring"
import { formatNumber } from "@/lib/locale"
import { useCachedState } from "@/lib/pageCache"

const P = "admin.brain.server."

/** The version of the connected brain, the limits set at its installation and their use. Read only; a brain that tells nothing has no block. */
export function BrainServer() {
  const t = useT()
  const [data, setData] = useCachedState<BrainState | null>("brain-state", null)
  const [error, setError] = useState<{ cause: unknown } | null>(null)
  const load = useCallback(async () => {
    try { setData(await getBrainState()); setError(null) } catch (cause) { setError({ cause }) }
  }, [setData])
  useEffect(() => { queueMicrotask(() => void load()) }, [load])
  if (!data?.Supported) return error ? <AnalyticsBlock title={t(P + "title")}><LoadError compact message={t(P + "loadError")} error={error.cause} onRetry={() => void load()} /></AnalyticsBlock> : null

  const { Limits: limit, Usage: use } = data
  const none = t(P + "unlimited")
  const count = (value: number | null) => (value === null ? none : formatNumber(value))
  const size = (value: number | null) => (value === null ? none : formatBytes(value))
  const time = (value: number | null) => (value === null ? none : formatDuration(value))
  const facts: [string, string][] = [
    ["version", data.Version || "—"],
    ["chatsAwake", formatNumber(use.ChatsAwake)],
    ["chatsAsleep", formatNumber(use.ChatsAsleep)],
    ["disk", formatBytes(use.DiskBytes)],
    ["awake", count(limit.Awake)],
    ["awakePerPerson", count(limit.AwakePerSubject)],
    ["chatsPerPerson", count(limit.ChatsPerSubject)],
    ["diskLimit", size(limit.DiskBytes)],
    ["diskPerChat", size(limit.DiskBytesPerChat)],
    ["sleepAfter", time(limit.SleepAfterSeconds)],
    ["removeAfter", time(limit.RemoveAfterSeconds)],
    ["statisticsKept", time(limit.StatisticsKeptSeconds)],
  ]
  return <AnalyticsBlock title={t(P + "title")} hint={t(P + "hint")}>
    <dl className="grid gap-x-8 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
      {facts.map(([key, value]) => <div key={key} className="min-w-0"><dt className="text-xs text-muted-foreground">{t(P + key)}</dt><dd className="mt-0.5 break-words tabular-nums text-foreground">{value}</dd></div>)}
    </dl>
  </AnalyticsBlock>
}
