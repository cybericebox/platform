"use client"

import { useT } from "@/i18n/useT"
import { useState } from "react"
import { getCapacity, getSettings, putSettings, type Conflict } from "@/api/resourceCalendar"
import { AnalyticsBlock } from "@/components/analytics/AnalyticsBlock"
import { DataTable, type Column } from "@/components/analytics/DataTable"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { SaveButton } from "@/components/ui/save-button"
import { useSavedDraft } from "@/lib/useSavedDraft"
import { FieldLabel } from "@/components/ui/field-label"
import { LoadError } from "@/components/ui/load-error"
import { NumberInput } from "@/components/ui/number-input"
import { LoadingArea } from "@/components/ui/spinner"
import { toast } from "@/components/ui/toast"
import { localizedError } from "@/i18n/apiError"
import { amountToText, isDoesNotFit, textToAmount, type AmountText } from "@/lib/resourceCalendar"
import { AllowConflictsDialog, BLOCK, Badge, formatAmount, formatWindow, useCalendarResource } from "./resourceView"

type Agent = NonNullable<Awaited<ReturnType<typeof getCapacity>>["Agents"]>[number]
const NONE: Conflict[] = []
const poolOf = (text: AmountText) => textToAmount(text) ?? { CPUMillicores: 0, MemoryBytes: 0 }

/** The always-on minimum of the test pool, and the capacity the calendar sees per agent. */
export function SettingsTab({ canWrite, onSaved }: { canWrite: boolean; onSaved: () => void }) {
  const t = useT()
  const settings = useCalendarResource("settings", getSettings, true)
  const capacity = useCalendarResource("capacity", getCapacity, true)
  const { draft: text, setDraft: setText, dirty, accept } = useSavedDraft(amountToText(settings.data?.TestPool), poolOf)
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
      accept(amountToText(result.Settings.TestPool), pool)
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

  const agents = capacity.data?.Agents ?? []
  const statesOf = (agent: Agent) => [
    agent.Used ? { value: "used", label: t("admin.resources.settings.used"), tone: "ok" as const } : { value: agent.Why || "disabled", label: t(`admin.resources.settings.why.${agent.Why || "disabled"}`), tone: undefined },
    ...(agent.Connected ? [] : [{ value: "offline", label: t("admin.resources.stats.offline"), tone: "warn" as const }]),
  ]
  const columns: Column<Agent>[] = [
    { key: "name", header: t("admin.resources.col.agent"), sortValue: (agent) => agent.Name, cell: (agent) => <span className="font-medium">{agent.Name}</span> },
    { key: "capacity", header: t("admin.resources.col.capacity"), sortValue: (agent) => agent.Capacity.CPUMillicores, cell: (agent) => agent.CPUUnlimited && agent.MemoryUnlimited ? t("admin.resources.settings.agentUnlimited") : formatAmount(agent.Capacity) },
    { key: "deviceMax", header: t("admin.resources.settings.deviceMax"), sortValue: (agent) => agent.DeviceMax.CPUMillicores, cell: (agent) => <span className="text-muted-foreground">{formatAmount(agent.DeviceMax)}</span> },
    { key: "state", header: t("admin.resources.col.state"), filterValues: statesOf, cell: (agent) => <span className="inline-flex flex-wrap gap-1.5">{statesOf(agent).map((state) => <Badge key={state.value} tone={state.tone}>{state.label}</Badge>)}</span> },
  ]
  return <div className="space-y-4">
    <AnalyticsBlock title={t("admin.resources.settings.testPool")} hint={t("admin.resources.settings.testPoolHelp")}>
        {settings.error && settings.data === null ? <LoadError className={BLOCK} message={t("admin.resources.settings.loadError")} error={settings.error} onRetry={() => void settings.refresh(true)} />
          : settings.data === null ? <LoadingArea className={BLOCK} label={t("admin.loading")} />
          : <form method="post" className="space-y-3" onSubmit={(event) => { event.preventDefault(); void save(false) }}>
            <div className="grid max-w-md grid-cols-2 gap-3">
              <div className="space-y-1"><FieldLabel htmlFor="pool-cpu" required help={t("admin.resources.settings.cpuHelp")}>{t("admin.resources.editor.cpuMillicores")}</FieldLabel><NumberInput id="pool-cpu" value={text.cpu} onChange={(cpu) => setText({ ...text, cpu })} disabled={!canWrite} /></div>
              <div className="space-y-1"><FieldLabel htmlFor="pool-memory" required help={t("admin.resources.settings.memoryHelp")}>{t("admin.resources.editor.memoryMiB")}</FieldLabel><NumberInput id="pool-memory" value={text.memoryMiB} onChange={(memoryMiB) => setText({ ...text, memoryMiB })} disabled={!canWrite} /></div>
            </div>
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            {conflicts.length > 0 && <ul className="space-y-1 text-sm" data-testid="settings-conflicts">{conflicts.map((conflict) => <li key={`${conflict.From}-${conflict.To}`} className="flex flex-wrap items-center gap-2"><Badge tone="danger">{t("admin.resources.conflict.pool")}</Badge><span className="tabular-nums">{formatWindow(conflict.From, conflict.To)}</span></li>)}</ul>}
            {canWrite && <SaveButton type="submit" dirty={dirty} busy={busy}>{t("admin.resources.settings.save")}</SaveButton>}
          </form>}
      </AnalyticsBlock>
    <AnalyticsBlock title={t("admin.resources.settings.capacity")} hint={capacity.data && (capacity.data.CPUUnlimited || capacity.data.MemoryUnlimited) ? t("admin.resources.settings.unlimited") : undefined}
      subtitle={capacity.data ? t("admin.resources.settings.totalLine", { amount: formatAmount(capacity.data.Total) }) : undefined}>
      <DataTable columns={columns} rows={capacity.data ? agents : undefined} loading={capacity.data === null && !capacity.error} error={capacity.data === null ? capacity.error : undefined} onRetry={() => void capacity.refresh(true)}
        errorMessage={t("admin.resources.settings.capacityError")} emptyMessage={t("admin.resources.settings.noAgents")}
        emptyAction={canWrite && <Button asChild><Link href="/agents?add=1">{t("admin.agents.add")}</Link></Button>} rowKey={(agent) => agent.ID} ariaLabel={t("admin.resources.settings.capacity")}
        defaultSort={{ field: "name", direction: "asc" }} search={{ label: t("admin.resources.settings.agentSearch"), text: (agent) => agent.Name }} />
    </AnalyticsBlock>
    <AllowConflictsDialog open={confirm} busy={busy} error={error} onCancel={() => { setConfirm(false); setError("") }} onConfirm={() => void save(true)} />
  </div>
}
