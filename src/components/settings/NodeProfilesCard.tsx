"use client"
import { useT } from "@/i18n/useT"
import { TriangleAlert } from "lucide-react"
import { useCallback, useEffect, useId, useRef, useState } from "react"
import { getNodeProfiles, saveNodeProfiles, type NodeProfile, type NodeProfileSettings } from "@/api/platformLimits"
import { localizedError } from "@/i18n/apiError"
import { hasCached, useCachedState } from "@/lib/pageCache"
import { useRole } from "@/lib/useRole"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { LoadError } from "@/components/ui/load-error"
import { LoadingArea } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"
import { toast } from "@/components/ui/toast"

const PROFILES: NodeProfile[] = ["Container", "MicroVM", "VM"]
const CACHE_KEY = "settings:node-profiles"

type Ticks = Record<NodeProfile, boolean>

function ticksOf(settings: NodeProfileSettings): Ticks {
  const value = (key: NodeProfile) => settings.Fields.find((field) => field.Key === key)?.Value === 1
  return { Container: value("Container"), MicroVM: value("MicroVM"), VM: value("VM") }
}

/** One switch per node profile; a switch saves at once, saves go one after another. */
export function NodeProfilesCard() {
  const t = useT()
  const canWrite = useRole().can("platform.settings.write")
  const idPrefix = useId()
  const [settings, setSettings] = useCachedState<NodeProfileSettings | null>(CACHE_KEY, null)
  const [ticks, setTicks] = useState<Ticks | null>(() => (settings ? ticksOf(settings) : null))
  const [loadError, setLoadError] = useState<{ cause: unknown } | null>(null)
  // The profile whose switching off was refused: at least one profile stays on.
  const [refused, setRefused] = useState<NodeProfile | null>(null)
  const shown = useRef(ticks)
  const queue = useRef<Promise<void>>(Promise.resolve())
  const pending = useRef(0)
  const edits = useRef(0)

  const show = useCallback((next: Ticks) => {
    shown.current = next
    setTicks(next)
  }, [])

  const load = useCallback(async () => {
    setLoadError(null)
    if (!hasCached(CACHE_KEY)) setSettings(null)
    const seen = edits.current
    try {
      const next = await getNodeProfiles()
      // A quiet refresh never overwrites what was switched since.
      if (edits.current !== seen) return
      setSettings(next)
      show(ticksOf(next))
    } catch (cause) {
      setLoadError({ cause })
    }
  }, [setSettings, show])

  useEffect(() => { queueMicrotask(() => void load()) }, [load])

  function toggle(profile: NodeProfile, on: boolean) {
    if (!shown.current) return
    const next = { ...shown.current, [profile]: on }
    if (!PROFILES.some((key) => next[key])) {
      setRefused(profile)
      return
    }
    setRefused(null)
    show(next)
    edits.current += 1
    pending.current += 1
    queue.current = queue.current.then(async () => {
      try {
        const saved = await saveNodeProfiles({ Container: Number(next.Container), MicroVM: Number(next.MicroVM), VM: Number(next.VM) })
        pending.current -= 1
        if (pending.current === 0) {
          setSettings(saved)
          show(ticksOf(saved))
        }
      } catch (err) {
        pending.current -= 1
        toast.error(localizedError(err))
        if (pending.current === 0) await load()
      }
    })
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t("admin.nodeProfiles.title")}</CardTitle>
      </CardHeader>
      {/* The height of the three rows, so the loader does not shift the page. */}
      <CardContent className="flex min-h-[7rem] flex-col gap-3">
        {loadError ? (
          <LoadError className="flex-1" compact message={t("admin.limits.loadError")} error={loadError.cause} onRetry={() => void load()} />
        ) : !settings || !ticks ? (
          <LoadingArea className="flex-1" label={t("admin.loading")} />
        ) : (
          PROFILES.map((profile) => {
            const id = `${idPrefix}-${profile}`
            const warning = ticks[profile] && !settings.RunnableNow[profile]
            return (
              <div key={profile} data-profile={profile} className="flex items-start gap-3">
                <Switch id={id} className="mt-px" checked={ticks[profile]} disabled={!canWrite} onCheckedChange={(on) => toggle(profile, on)}
                  aria-invalid={refused === profile || undefined} aria-describedby={warning || refused === profile ? `${id}-note` : undefined} />
                <div className="min-w-0">
                  <label htmlFor={id} className="block text-sm font-medium">{t(`admin.nodeProfiles.${profile}`)}</label>
                  <div id={`${id}-note`}>
                    {warning && (
                      <p className="flex items-start gap-1 text-xs font-medium text-[var(--ib-warn)]">
                        <TriangleAlert size={14} className="mt-px shrink-0" aria-hidden />
                        <span>{t("admin.nodeProfiles.notRunnable")}</span>
                      </p>
                    )}
                    {refused === profile && <p role="alert" className="text-xs font-medium text-destructive">{t("admin.nodeProfiles.oneRequired")}</p>}
                  </div>
                </div>
              </div>
            )
          })
        )}
      </CardContent>
    </Card>
  )
}
