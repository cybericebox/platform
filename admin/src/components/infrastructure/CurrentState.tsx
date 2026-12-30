"use client"

import { useT } from "@/i18n/useT"
import { useState } from "react"
import { AnalyticsBlock } from "@/components/analytics/AnalyticsBlock"
import { DataTable, type Column } from "@/components/analytics/DataTable"
import { TimeText } from "@ui/table/DsTable"
import { Button } from "@/components/ui/button"
import { FieldHelp } from "@/components/ui/field-help"
import { Switch } from "@/components/ui/switch"
import type { CurrentLab } from "@/api/infrastructure"
import { MonitoringFacts } from "@/components/infrastructure/MonitoringFacts"
import { formatListDateTime } from "@/lib/locale"

const rowKey = (row: CurrentLab) => `${row.EventID}:${row.EventTeamID}:${row.LabGroupName}`

// The full merged current state of every lab group of the shown events.
export function CurrentState({ rows, includeRecent, onIncludeRecent, loadError, errorCause, onRetry }: {
  rows: CurrentLab[]
  includeRecent: boolean
  onIncludeRecent: (value: boolean) => void
  loadError: string
  errorCause?: unknown
  onRetry: () => void
}) {
  const t = useT()
  const [open, setOpen] = useState<string | null>(null)
  const teamOf = (row: CurrentLab) => row.TeamName || t("admin.labs.moderatorsTeam")
  const columns: Column<CurrentLab>[] = [
    { key: "event", header: t("admin.labs.obs.event"), sortValue: (row) => row.EventName, filterValues: (row) => [{ value: row.EventID, label: row.EventName }], cell: (row) => <span className="font-medium">{row.EventName}</span> },
    { key: "team", header: t("admin.labs.obs.team"), sortValue: teamOf, cell: (row) => teamOf(row) },
    { key: "labGroup", header: t("admin.labs.obs.labGroup"), sortValue: (row) => row.LabGroupName, cell: (row) => <span className="text-muted-foreground">{row.LabGroupName || "—"}</span> },
    { key: "observed", header: t("admin.labs.obs.observed"), sortValue: (row) => row.UpdatedAt, cell: (row) => <span className="text-muted-foreground"><TimeText iso={row.UpdatedAt}>{formatListDateTime(row.UpdatedAt)}</TimeText></span> },
  ]
  return <AnalyticsBlock title={t("admin.labs.obs.title")} hint={t("admin.labs.obs.titleHelp")}
    actions={<span className="inline-flex items-center gap-2 text-sm text-muted-foreground">
      <Switch checked={includeRecent} onCheckedChange={onIncludeRecent} aria-label={t("admin.labs.obs.includeRecent")} />
      <span>{t("admin.labs.obs.includeRecent")}</span>
      <FieldHelp text={t("admin.labs.obs.includeRecentHelp")} />
    </span>}>
    <DataTable<CurrentLab> ariaLabel={t("admin.labs.obs.title")} columns={columns} rows={rows} rowKey={rowKey} defaultSort={{ field: "observed", direction: "desc" }}
      error={loadError ? errorCause ?? true : undefined} errorMessage={loadError} onRetry={onRetry} emptyMessage={t("admin.labs.obs.empty")}
      search={{ label: t("admin.labs.obs.search"), text: (row) => `${row.EventName} ${teamOf(row)} ${row.LabGroupName}` }}
      actionsLabel={t("admin.labs.obs.data")} rowActions={(row) => <Button type="button" variant="ghost" aria-expanded={open === rowKey(row)} onClick={() => setOpen((now) => now === rowKey(row) ? null : rowKey(row))}>{t("admin.labs.obs.viewMetrics")}</Button>}
      renderDetail={(row) => open === rowKey(row) ? <div className="bg-[var(--ib-table-head)] px-4 py-2"><MonitoringFacts payload={row.Payload} /></div> : null} />
  </AnalyticsBlock>
}
