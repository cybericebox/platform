"use client"

import { OnChange } from "@ui/page/OnChange"
import { useT } from "@/i18n/useT"
import { useState } from "react"
import Link from "next/link"
import { getSettings, putSettings, type Amount, type Conflict, type Stats } from "@/api/resourceCalendar"
import { AnalyticsBlock } from "@/components/analytics/AnalyticsBlock"
import { Button } from "@/components/ui/button"
import { SaveButton } from "@/components/ui/save-button"
import { FieldLabel } from "@/components/ui/field-label"
import { LoadError } from "@/components/ui/load-error"
import { NumberField } from "@ui/controls/number-field"
import { LoadingArea } from "@/components/ui/spinner"
import { toast } from "@/components/ui/toast"
import { localizedError } from "@/i18n/apiError"
import { useSavedDraft } from "@/lib/useSavedDraft"
import { GIB, isDoesNotFit } from "@/lib/resourceCalendar"
import { ObservationBlock } from "./ObservationBlock"
import { AllowConflictsDialog, BLOCK, Badge, formatAmount, formatWindow, useCalendarResource } from "./resourceView"

const NONE: Conflict[] = []
type PoolText = { cpu: string; memory: string }
// The form speaks in whole processors and gibibytes; the API in thousandths and bytes.
const shown = (value: number) => (value ? String(Math.round(value * 1000) / 1000) : "")
const textOf = (amount: Amount | null | undefined): PoolText => ({ cpu: shown((amount?.CPUMillicores ?? 0) / 1000), memory: shown((amount?.MemoryBytes ?? 0) / GIB) })
const poolOf = (text: PoolText): Amount => ({ CPUMillicores: Math.round((Number(text.cpu) || 0) * 1000), MemoryBytes: Math.round((Number(text.memory) || 0) * GIB) })

/** The always-on minimum of the test pool, and what the clusters hold now. */
export function SettingsTab({ canWrite, onSaved, stats, statsError, onRetryStats }: { canWrite: boolean; onSaved: () => void; stats: Stats | null; statsError: unknown; onRetryStats: () => void }) {
  const t = useT()
  const settings = useCalendarResource("settings", getSettings, true)
  const { draft: text, setDraft: setText, dirty, accept } = useSavedDraft(textOf(settings.data?.TestPool), poolOf)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [conflicts, setConflicts] = useState<Conflict[]>(NONE)
  const [confirm, setConfirm] = useState(false)

  async function save(allowConflicts: boolean) {
    if (!canWrite || busy || !dirty) return
    const pool = poolOf(text)
    setBusy(true)
    setError("")
    try {
      const result = await putSettings({ TestPool: pool, ...(allowConflicts ? { AllowConflicts: true } : {}) })
      settings.setData(result.Settings)
      setConflicts(result.Conflicts ?? NONE)
      accept(textOf(result.Settings.TestPool), pool)
      setConfirm(false)
      toast.success(t("admin.resources.settings.saved"))
      onSaved()
    } catch (err) {
      if (!allowConflicts && isDoesNotFit(err)) setConfirm(true)
      else setError(localizedError(err))
    } finally {
      setBusy(false)
    }
  }

  return <div className="space-y-4">
    <div className="max-w-2xl space-y-3">
      <AnalyticsBlock title={t("admin.resources.settings.testPool")}>
        {settings.error && settings.data === null ? <LoadError className={BLOCK} message={t("admin.resources.settings.loadError")} error={settings.error} onRetry={() => void settings.refresh(true)} />
          : settings.data === null ? <LoadingArea className={BLOCK} label={t("admin.loading")} />
          : <form method="post" noValidate className="space-y-3" onSubmit={(event) => { event.preventDefault(); void save(false) }}>
            <p className="text-sm text-muted-foreground">{t("admin.resources.settings.testPoolHelp")}{stats && ` ${t("admin.resources.settings.held", { amount: formatAmount(stats.TestLabsHeld) })}`}</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1"><FieldLabel htmlFor="pool-cpu" required>{t("admin.resources.settings.cpu")}</FieldLabel><NumberField decimal id="pool-cpu" value={text.cpu} onValue={(cpu) => setText({ ...text, cpu })} disabled={!canWrite} /></div>
              <div className="space-y-1"><FieldLabel htmlFor="pool-memory" required>{t("admin.resources.settings.memory")}</FieldLabel><NumberField decimal id="pool-memory" value={text.memory} onValue={(memory) => setText({ ...text, memory })} disabled={!canWrite} /></div>
            </div>
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            {conflicts.length > 0 && <ul className="space-y-1 text-sm" data-testid="settings-conflicts">{conflicts.map((conflict) => <li key={`${conflict.From}-${conflict.To}`} className="flex flex-wrap items-center gap-2"><Badge tone="danger">{t("admin.resources.conflict.pool")}</Badge><span className="tabular-nums">{formatWindow(conflict.From, conflict.To)}</span></li>)}</ul>}
            {canWrite && <div className="flex gap-2"><OnChange dirty={dirty || busy}>
              <Button type="button" variant="outline" disabled={busy || !dirty} onClick={() => { setText(textOf(settings.data?.TestPool)); setError(""); setConflicts(NONE) }}>{t("admin.settings.cancel")}</Button>
              <SaveButton type="submit" dirty={dirty} busy={busy}>{t("admin.resources.settings.save")}</SaveButton>
            </OnChange></div>}
          </form>}
      </AnalyticsBlock>
      <p className="text-sm text-muted-foreground">{t("admin.resources.settings.clustersNote")} <Link href="/laboratory/clusters" className="text-primary hover:underline">{t("admin.resources.settings.clustersLink")}</Link></p>
    </div>
    <ObservationBlock stats={stats} error={statsError} onRetry={onRetryStats} />
    <AllowConflictsDialog open={confirm} busy={busy} error={error} onCancel={() => { setConfirm(false); setError("") }} onConfirm={() => void save(true)} />
  </div>
}
