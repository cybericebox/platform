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

/** The events that run now or start soon; a row that has no stands leaves its cell empty. */
export function EventsBlock({ events, canCreate }: { events: DashboardEvent[]; canCreate: boolean }) {
  const t = useT()
  const mayOpen = useMayOpen()
  const columns = ["name", "status", "when", "participants", "stands"].map((key) => ({ key, label: t(`admin.events.col.${key}`) }))
  const cells = (event: DashboardEvent) => [
    mayOpen("/events") ? <Link key="name" href={`/events/detail?id=${encodeURIComponent(event.ID)}`} className="block max-w-[min(24rem,100%)] truncate font-medium text-foreground hover:underline" data-overflow-tip={event.Name || event.Tag}>{event.Name || event.Tag}</Link>
      : <span key="name" className="block max-w-[min(24rem,100%)] truncate font-medium" data-overflow-tip={event.Name || event.Tag}>{event.Name || event.Tag}</span>,
    event.Running ? <EventStatusBadge key="status" status="started" />
      : event.LifecycleStatus ? <EventStatusBadge key="status" status={event.LifecycleStatus} /> : null,
    event.StartAt || event.FinishAt ? <EventWhen key="when" t={t} StartAt={event.StartAt} FinishAt={event.FinishAt} /> : "—",
    event.Participants === undefined ? null : formatNumber(event.Participants),
    event.StandsTotal ? `${event.StandsReady ?? 0}/${event.StandsTotal}` : null,
  ]
  const label = t("admin.dashboard.nowSoon")
  return <AnalyticsBlock title={label} actions={mayOpen("/events") && <Link href="/events" className="text-sm text-primary hover:underline">{t("admin.dashboard.allEvents")}</Link>}>
    <TableWrap label={label} rows={4} className="ib-table-inset">
      <table aria-label={label} className="ib-table ib-table--cards">
        <thead><tr>{columns.map((column) => <Th key={column.key}>{column.label}</Th>)}</tr></thead>
        {events.length === 0
          ? <TableState colSpan={columns.length} kind="empty" message={t("admin.dashboard.nowSoonNone")}
            action={canCreate ? <Button asChild><Link href="/events?new=1">{t("admin.dashboard.action.createEvent")}</Link></Button> : undefined} />
          : <tbody>{events.map((event) => <tr key={event.ID}>
            {cells(event).map((cell, index) => <td key={columns[index].key} className={index === 0 ? "ib-table__primary" : undefined} data-label={index && cell !== null ? columns[index].label : undefined}>{cell}</td>)}
          </tr>)}</tbody>}
      </table>
    </TableWrap>
  </AnalyticsBlock>
}
