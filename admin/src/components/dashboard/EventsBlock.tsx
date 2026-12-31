"use client"

import Link from "next/link"
import { AnalyticsBlock } from "@/components/analytics/AnalyticsBlock"
import { EventStatusBadge } from "@/components/events/EventStatusBadge"
import { EventWhen } from "@/components/events/EventWhen"
import { Button } from "@/components/ui/button"
import { TableState, TableWrap, Th } from "@ui/table/DsTable"
import { useT } from "@/i18n/useT"
import { useMayOpen } from "@/components/shell/useMayOpen"
import { formatNumber } from "@/lib/locale"
import type { DashboardEvent } from "@/api/dashboard"

/** The events that run now or start soon; a row with no stands says so with a dash. */
export function EventsBlock({ events, canCreate }: { events: DashboardEvent[]; canCreate: boolean }) {
  const t = useT()
  const mayOpen = useMayOpen()
  const columns = ["name", "status", "when", "participants", "stands"].map((key) => ({ key, label: t(`admin.events.col.${key}`) }))
  const cells = (event: DashboardEvent) => [
    mayOpen("/events") ? <Link key="name" href={`/events/detail?id=${encodeURIComponent(event.ID)}`} className="block truncate font-medium text-foreground hover:underline max-md:whitespace-normal" data-overflow-tip={event.Name || event.Tag}>{event.Name || event.Tag}</Link>
      : <span key="name" className="block truncate font-medium max-md:whitespace-normal" data-overflow-tip={event.Name || event.Tag}>{event.Name || event.Tag}</span>,
    event.Running ? <EventStatusBadge key="status" status="started" />
      : event.LifecycleStatus ? <EventStatusBadge key="status" status={event.LifecycleStatus} /> : null,
    event.StartAt || event.FinishAt ? <EventWhen key="when" t={t} StartAt={event.StartAt} FinishAt={event.FinishAt} /> : "—",
    event.Participants === undefined ? null : formatNumber(event.Participants),
    event.StandsTotal ? `${formatNumber(event.StandsReady ?? 0)}/${formatNumber(event.StandsTotal)}` : "—",
  ]
  const label = t("admin.dashboard.nowSoon")
  return <AnalyticsBlock title={label} actions={mayOpen("/events") && <Link href="/events" className="text-sm text-primary hover:underline">{t("admin.dashboard.allEvents")}</Link>}>
    <TableWrap label={label} rows={4} className="ib-table-inset">
      <table aria-label={label} className="ib-table ib-table--cards ib-table--content">
        <thead><tr>{columns.map((column, index) => <Th key={column.key} className={index === 0 ? "w-full" : undefined}>{column.label}{index === 0 && <span aria-hidden className="ib-table__least w-52" />}</Th>)}</tr></thead>
        {events.length === 0
          ? <TableState colSpan={columns.length} kind="empty" message={t("admin.dashboard.nowSoonNone")}
            action={canCreate ? <Button asChild><Link href="/events?new=1">{t("admin.dashboard.action.createEvent")}</Link></Button> : undefined} />
          : <tbody>{events.map((event) => <tr key={event.ID}>
            {cells(event).map((cell, index) => <td key={columns[index].key} className={index === 0 ? "ib-table__primary ib-table__grow" : undefined} data-label={index && cell !== null ? columns[index].label : undefined}>{cell}</td>)}
          </tr>)}</tbody>}
      </table>
    </TableWrap>
  </AnalyticsBlock>
}
