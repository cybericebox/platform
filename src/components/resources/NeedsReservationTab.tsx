"use client"

import { useT } from "@/i18n/useT"
import { CalendarClock } from "lucide-react"
import type { Event } from "@/api/events/catalog"
import { DataTable, type Column } from "@/components/analytics/DataTable"
import { TimeText } from "@/components/common/DsTable"
import { Button } from "@/components/ui/button"
import { formatDateTime } from "@/lib/locale"

type Target = { eventID: string; name: string }

// The server decides which events need a reservation (GET /api/events?needsReservation=true), so the list has no 200-event cap.
export function NeedsReservationTab({ events, error, onRetry, canRead, onEdit }: {
  events: Event[] | null
  error: unknown
  onRetry: () => void
  canRead: boolean
  onEdit: (target: Target) => void
}) {
  const t = useT()
  const statusOf = (event: Event) => { const value = event.LifecycleStatus ?? "not_published"; return { value, label: t(`admin.events.lifecycle.${value}`) } }
  const columns: Column<Event>[] = [
    { key: "event", header: t("admin.resources.col.event"), sortValue: (event) => event.Name || event.Tag, cell: (event) => <span className="font-medium text-foreground">{event.Name || event.Tag}</span> },
    { key: "start", header: t("admin.resources.needs.col.start"), sortValue: (event) => Date.parse(event.AvailableFrom), cell: (event) => <TimeText iso={event.AvailableFrom}>{formatDateTime(event.AvailableFrom, { dateStyle: "short", timeStyle: "short" })}</TimeText> },
    { key: "status", header: t("admin.resources.col.state"), filterValues: (event) => [statusOf(event)], sortValue: (event) => statusOf(event).label, cell: (event) => statusOf(event).label },
    { key: "actions", header: t("admin.resources.col.actions"), cell: (event) => canRead && <Button type="button" variant="outline" size="sm" onClick={() => onEdit({ eventID: event.ID, name: event.Name })}><CalendarClock className="mr-2 h-4 w-4" aria-hidden />{t("admin.resources.editor.open")}</Button> },
  ]
  return <DataTable fill columns={columns} rows={events ?? undefined} rowKey={(event) => event.ID} loading={events === null && !error} error={events === null ? error : undefined} onRetry={onRetry} ariaLabel={t("admin.resources.tabs.needs")}
    search={{ label: t("admin.resources.requests.search"), text: (event) => `${event.Name} ${event.Tag}` }} defaultSort={{ field: "start", direction: "asc" }} emptyMessage={t("admin.resources.needs.empty")} errorMessage={t("admin.resources.needs.loadError")} />
}
