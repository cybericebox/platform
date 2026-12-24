"use client"
import { useT } from "@/i18n/useT"
import { TriangleAlert } from "lucide-react"
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react"
import { getNodeProfiles, saveNodeProfiles, type NodeProfile, type NodeProfileSettings } from "@/api/platformLimits"
import { localizedError } from "@/i18n/apiError"
import { hasCached, useCachedState } from "@/lib/pageCache"
import { useRole } from "@/lib/useRole"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { LoadError } from "@/components/ui/load-error"
import { LoadingArea } from "@/components/ui/spinner"
import { HoverTooltip } from "@/components/ui/hover-tooltip"
import { Switch } from "@/components/ui/switch"
import { CardActions } from "@/components/settings/CardActions"
import { toast } from "@/components/ui/toast"

const PROFILES: NodeProfile[] = ["Container", "MicroVM", "VM"]
const CACHE_KEY = "settings:node-profiles"

type Ticks = Record<NodeProfile, boolean>

function ticksOf(settings: NodeProfileSettings): Ticks {
  const value = (key: NodeProfile) => settings.Fields.find((field) => field.Key === key)?.Value === 1
  return { Container: value("Container"), MicroVM: value("MicroVM"), VM: value("VM") }
}

/** One switch per node profile; the changed set is saved with the card's "Save". */
export function NodeProfilesCard() {
  const t = useT()
  const canWrite = useRole().can("platform.settings.write")
  const idPrefix = useId()
  const [settings, setSettings] = useCachedState<NodeProfileSettings | null>(CACHE_KEY, null)
  // The switches not saved yet; null shows the saved set.
  const [draft, setDraft] = useState<Ticks | null>(null)
  const [loadError, setLoadError] = useState<{ cause: unknown } | null>(null)
  // The profile whose switching off was refused: at least one profile stays on.
  const [refused, setRefused] = useState<NodeProfile | null>(null)
  const [saving, setSaving] = useState(false)
  const latest = useRef(draft)
  useLayoutEffect(() => { latest.current = draft }, [draft])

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

  const saved = settings ? ticksOf(settings) : null
  const ticks = draft ?? saved
  const dirty = !!draft && !!saved && PROFILES.some((key) => draft[key] !== saved[key])

  function toggle(profile: NodeProfile, on: boolean) {
    if (!ticks) return
    const next = { ...ticks, [profile]: on }
    if (!PROFILES.some((key) => next[key])) {
      setRefused(profile)
      return
    }
    setRefused(null)
    setDraft(next)
  }

  function cancel() {
    setRefused(null)
    setDraft(null)
  }

  async function save() {
    if (saving || !dirty || !draft) return
    const submitted = draft
    setSaving(true)
    try {
      setSettings(await saveNodeProfiles({ Container: Number(submitted.Container), MicroVM: Number(submitted.MicroVM), VM: Number(submitted.VM) }))
      // What was switched while saving stays unsaved.
      if (latest.current === submitted) setDraft(null)
      toast.success(t("admin.limits.saved"))
    } catch (err) {
      toast.error(localizedError(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t("admin.nodeProfiles.title")}</CardTitle>
      </CardHeader>
      {/* The height of the three rows, so the loader does not shift the page. */}
      <CardContent className="flex min-h-[7rem] flex-col gap-3">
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
                      aria-invalid={refused === profile || undefined} aria-describedby={[warning && `${id}-state`, refused === profile && `${id}-note`].filter(Boolean).join(" ") || undefined} />
                    <label htmlFor={id} className="min-w-0 flex-1 text-sm font-medium">{t(`admin.nodeProfiles.${profile}`)}</label>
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
            {canWrite && <CardActions dirty={dirty} busy={saving} onSave={() => void save()} onCancel={cancel} />}
          </>
        )}
      </CardContent>
    </Card>
  )
}
