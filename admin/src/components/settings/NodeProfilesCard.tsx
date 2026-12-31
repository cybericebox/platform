"use client"
import { useT } from "@/i18n/useT"
import { TriangleAlert } from "lucide-react"
import { useCallback, useEffect, useId, useRef, useState } from "react"
import { getNodeProfiles, saveNodeProfiles, type NodeProfile, type NodeProfileSettings } from "@/api/platformLimits"
import { localizedError } from "@/i18n/apiError"
import { hasCached, useCachedState } from "@/lib/pageCache"
import { useRole } from "@/lib/useRole"
import { FormCard } from "@ui/page/FormPage"
import { LoadError } from "@/components/ui/load-error"
import { LoadingArea } from "@/components/ui/spinner"
import { HoverTooltip } from "@/components/ui/hover-tooltip"
import { Switch } from "@/components/ui/switch"
import { toast } from "@/components/ui/toast"

const PROFILES: NodeProfile[] = ["Container", "MicroVM", "VM"]
const CACHE_KEY = "settings:node-profiles"

type Ticks = Record<NodeProfile, boolean>

function ticksOf(settings: NodeProfileSettings): Ticks {
  const value = (key: NodeProfile) => settings.Fields.find((field) => field.Key === key)?.Value === 1
  return { Container: value("Container"), MicroVM: value("MicroVM"), VM: value("VM") }
}

/** One switch per node profile; each saves by itself. Running stands are not touched: the set says what the catalog takes. */
export function NodeProfilesCard() {
  const t = useT()
  const canWrite = useRole().can("platform.settings.write")
  const idPrefix = useId()
  const [settings, setSettings] = useCachedState<NodeProfileSettings | null>(CACHE_KEY, null)
  // What the person chose and the server has not answered yet; null shows the saved set.
  const [draft, setDraft] = useState<Ticks | null>(null)
  const [loadError, setLoadError] = useState<{ cause: unknown } | null>(null)
  // The profile whose switching off was refused: at least one profile stays on.
  const [refused, setRefused] = useState<NodeProfile | null>(null)
  // Saves go one after another, so quick changes never race; only the last answer is shown.
  const queue = useRef(Promise.resolve())
  const newest = useRef(0)

  const load = useCallback(async () => {
    setLoadError(null)
    if (!hasCached(CACHE_KEY)) setSettings(null)
    try {
      setSettings(await getNodeProfiles())
    } catch (cause) {
      setLoadError({ cause })
    }
  }, [setSettings])

  useEffect(() => { queueMicrotask(() => void load()) }, [load])

  const ticks = draft ?? (settings ? ticksOf(settings) : null)

  function toggle(profile: NodeProfile, on: boolean) {
    if (!ticks) return
    const next = { ...ticks, [profile]: on }
    if (!PROFILES.some((key) => next[key])) {
      setRefused(profile)
      return
    }
    setRefused(null)
    setDraft(next)
    const mine = ++newest.current
    queue.current = queue.current.then(async () => {
      try {
        const answer = await saveNodeProfiles({ Container: Number(next.Container), MicroVM: Number(next.MicroVM), VM: Number(next.VM) })
        setSettings(answer)
        if (mine !== newest.current) return
        setDraft(null)
        toast.success(t("admin.nodeProfiles.saved"), { id: CACHE_KEY })
      } catch (err) {
        if (mine !== newest.current) return
        setDraft(null)
        toast.error(localizedError(err), { id: CACHE_KEY })
      }
    })
  }

  return (
    <FormCard title={t("admin.nodeProfiles.title")}>
      {/* The height of the three rows, so the loader does not shift the page. */}
      <div className="flex min-h-[11rem] flex-col gap-3">
        {loadError ? (
          <LoadError className="flex-1" message={t("admin.limits.loadError")} error={loadError.cause} onRetry={() => void load()} />
        ) : !settings || !ticks ? (
          <LoadingArea className="flex-1" label={t("admin.loading")} />
        ) : (
          <>
            {PROFILES.map((profile) => {
              const id = `${idPrefix}-${profile}`
              const warning = ticks[profile] && !settings.RunnableNow[profile]
              return (
                <div key={profile} data-profile={profile} className="space-y-1">
                  <div className="flex items-center gap-3">
                    <Switch id={id} checked={ticks[profile]} disabled={!canWrite} onCheckedChange={(on) => toggle(profile, on)}
                      aria-invalid={refused === profile || undefined} aria-describedby={[`${id}-hint`, warning && `${id}-state`, refused === profile && `${id}-note`].filter(Boolean).join(" ")} />
                    <span className="min-w-0 flex-1">
                      <label htmlFor={id} className="block text-sm font-medium">{t(`admin.nodeProfiles.${profile}`)}</label>
                      <span id={`${id}-hint`} className="block text-xs text-muted-foreground">{t(`admin.nodeProfiles.${profile}Hint`)}</span>
                    </span>
                    {warning && (
                      <HoverTooltip text={t("admin.nodeProfiles.notRunnable")} describe tap>
                        <span id={`${id}-state`} tabIndex={0} className="flex shrink-0 items-center gap-1 text-xs font-medium text-[var(--ib-warn)]">
                          <TriangleAlert size={14} aria-hidden />{t("admin.nodeProfiles.noServer")}
                        </span>
                      </HoverTooltip>
                    )}
                  </div>
                  {refused === profile && <p id={`${id}-note`} role="alert" className="text-xs font-medium text-destructive">{t("admin.nodeProfiles.oneRequired")}</p>}
                </div>
              )
            })}
          </>
        )}
      </div>
    </FormCard>
  )
}
