"use client"

import { useT } from "@/i18n/useT"
import { useState } from "react"
import { acknowledgeAlarm, listOpenAlarms, type Alarm } from "@/api/resourceCalendar"
import { Button } from "@/components/ui/button"
import { DataTable, type Column } from "@/components/analytics/DataTable"
import { TimeText } from "@/components/common/DsTable"
import { toastApiError } from "@/components/ui/toastApiError"
import { formatDateTime } from "@/lib/locale"
import { Badge, useCalendarResource } from "./resourceView"
import { amountColumn } from "./StatsTab"

export function AlarmsTab({ canWrite, version, onChanged }: { canWrite: boolean; version: number; onChanged: () => void }) {
  const t = useT()
  const { data, error, refresh, setData } = useCalendarResource("alarms", listOpenAlarms, true, String(version))
  const [busy, setBusy] = useState<string | null>(null)

  async function acknowledge(alarm: Alarm) {
    setBusy(alarm.ID)
    try {
      const saved = await acknowledgeAlarm(alarm.ID)
      setData((current) => current && current.map((item) => (item.ID === alarm.ID ? { ...item, ...saved } : item)))
      onChanged()
    } catch (err) {
      toastApiError(err, () => void acknowledge(alarm))
    } finally {
      setBusy(null)
    }
  }

  const name = (alarm: Alarm) => alarm.EventName || alarm.EventTag || "—"
  const kind = (alarm: Alarm) => t(`admin.resources.alarms.kind.${alarm.Kind}`)
  const acked = (alarm: Alarm) => alarm.AckedAt ? { value: "acked", label: t("admin.resources.alarms.acked") } : { value: "open", label: t("admin.resources.alarms.open") }
  const columns: Column<Alarm>[] = [
    { key: "event", header: t("admin.resources.col.event"), sortValue: name, cell: (alarm) => <span className="font-medium text-foreground">{name(alarm)}</span> },
    { key: "kind", header: t("admin.resources.alarms.kind"), sortValue: kind, filterValues: (alarm) => [{ value: alarm.Kind, label: kind(alarm) }], cell: (alarm) => <span className="inline-flex flex-wrap items-center gap-1.5"><Badge tone="warn">{kind(alarm)}</Badge><span className="text-xs text-muted-foreground">{t("admin.resources.alarms.stage", { stage: alarm.Stage })}</span></span> },
    { key: "agent", header: t("admin.resources.col.agent"), sortValue: (alarm) => alarm.AgentName, filterValues: (alarm) => alarm.AgentID ? [{ value: alarm.AgentID, label: alarm.AgentName }] : [], cell: (alarm) => alarm.Units > 0 ? `${alarm.AgentName || "—"} ×${alarm.Units}` : alarm.AgentName || "—" },
    amountColumn("shortage", t("admin.resources.alarms.shortage"), (alarm) => alarm.Shortage),
    { key: "raised", header: t("admin.resources.alarms.raised"), sortValue: (alarm) => Date.parse(alarm.RaisedAt), cell: (alarm) => <TimeText iso={alarm.RaisedAt}>{formatDateTime(alarm.RaisedAt, { dateStyle: "short", timeStyle: "short" })}</TimeText> },
    { key: "state", header: t("admin.resources.col.state"), sortValue: (alarm) => acked(alarm).label, filterValues: (alarm) => [acked(alarm)], cell: (alarm) => alarm.AckedAt || !canWrite ? <Badge>{acked(alarm).label}</Badge>
      : <Button type="button" variant="outline" size="sm" busy={busy === alarm.ID} busyLabel={t("busy.confirming")} onClick={() => void acknowledge(alarm)}>{t("admin.resources.alarms.acknowledge")}</Button> },
  ]
  return <DataTable fill columns={columns} rows={data ?? undefined} rowKey={(alarm) => alarm.ID} loading={data === null && !error} error={data === null ? error ?? undefined : undefined} onRetry={() => void refresh(true)} ariaLabel={t("admin.resources.tabs.alarms")}
    search={{ label: t("admin.resources.alarms.search"), text: (alarm) => `${name(alarm)} ${alarm.AgentName}` }} defaultSort={{ field: "raised", direction: "desc" }} emptyMessage={t("admin.resources.alarms.empty")} errorMessage={t("admin.resources.alarms.loadError")} />
}
