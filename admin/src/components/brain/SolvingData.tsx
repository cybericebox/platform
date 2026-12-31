"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { getStatsDefaults, setStatsDefault, type StatsMode } from "@/api/brain"
import { AnalyticsBlock } from "@/components/analytics/AnalyticsBlock"
import { LoadError } from "@/components/ui/load-error"
import { Segmented } from "@/components/ui/segmented"
import { LoadingArea } from "@/components/ui/spinner"
import { toast } from "@/components/ui/toast"
import { localizedError } from "@/i18n/apiError"
import { useT } from "@/i18n/useT"
import { useCachedState } from "@/lib/pageCache"

const SOURCE = "events"
const MODES: StatsMode[] = ["off", "final", "continuous"]

/** When the figures about solving the tasks of events go to Cyber Brain. It saves by itself. */
export function SolvingData({ canWrite }: { canWrite: boolean }) {
  const t = useT()
  const [mode, setMode] = useCachedState<StatsMode | null>("brain-solving", null)
  const [error, setError] = useState<{ cause: unknown } | null>(null)
  // Saves stand in a queue so quick changes never race; the server's value is read back only after a failure.
  const queue = useRef(Promise.resolve())
  const latest = useRef(0)
  const load = useCallback(async () => {
    try {
      const list = (await getStatsDefaults()).Sources ?? []
      setMode(list.find((one) => one.Source === SOURCE)?.Mode ?? "off")
      setError(null)
    } catch (cause) { setError({ cause }) }
  }, [setMode])
  useEffect(() => { queueMicrotask(() => void load()) }, [load])

  function change(next: StatsMode) {
    setMode(next)
    const change = ++latest.current
    queue.current = queue.current.then(async () => {
      try {
        await setStatsDefault(SOURCE, next)
        if (change === latest.current) toast.success(t("admin.brain.solving.saved", { mode: t(`admin.brain.solving.mode.${next}`) }), { id: "brain-solving" })
      } catch (err) {
        toast.error(localizedError(err))
        if (change === latest.current) await load()
      }
    })
  }

  return <AnalyticsBlock title={t("admin.brain.solving.title")}>
    {!mode ? error ? <LoadError compact message={t("admin.brain.solving.loadError")} error={error.cause} onRetry={() => void load()} /> : <LoadingArea compact label={t("admin.loading")} />
      : <>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm font-medium">{t("admin.brain.solving.events")}</span>
          <Segmented<StatsMode> label={t("admin.brain.solving.events")} value={mode} onChange={change} className="ib-seg--stack"
            options={MODES.map((value) => ({ value, label: t(`admin.brain.solving.mode.${value}`), disabled: !canWrite }))} />
        </div>
        <ul className="mt-3 list-disc pl-5 text-sm">
          {(["solves", "time", "hints", "labs"] as const).map((what) => <li key={what}>{t(`admin.brain.solving.sent.${what}`)}</li>)}
        </ul>
        <p className="mt-2 text-xs text-muted-foreground">{t("admin.brain.solving.note")}</p>
      </>}
  </AnalyticsBlock>
}
