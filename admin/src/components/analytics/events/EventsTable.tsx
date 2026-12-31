"use client"

import { useT } from "@/i18n/useT"
import Link from "next/link"
import { CsvExportButton, type Column } from "@/components/analytics"
import { PagedTable } from "@/components/analytics/PagedTable"
import { ChartColumn } from "lucide-react"
import { Button } from "@/components/ui/button"
import { HoverTooltip } from "@/components/ui/hover-tooltip"
import { useEventSiteAddress } from "@/lib/eventSite"
import type { EventAnalyticsRow } from "@/api/platformAnalyticsCatalog"
import { formatCount, formatDuration, formatPercent } from "./format"
import { EventWhen } from "@/components/events/EventWhen"
import { EventStatusBadge } from "@/components/events/EventStatusBadge"
import type { Event } from "@/api/events/catalog"

export function eventHref(id: string): string {
  return `/events/detail?id=${encodeURIComponent(id)}`
}

/** The event's own analytics: the /manage/results/analytics page of its site, one icon at the end of the row. */
export function EventAnalyticsLink({ tag }: { tag: string }) {
  const t = useT()
  const { address } = useEventSiteAddress(tag, "/manage/results/analytics/tasks")
  if (!address) return null
  const label = t("admin.platformAnalytics.events.openAnalytics")
  return <HoverTooltip text={label}>
    <Button asChild type="button" variant="ghost" size="icon" className="text-muted-foreground hover:text-foreground">
      <a href={address} target="_blank" rel="noopener noreferrer" aria-label={`${label}: ${tag}`}><ChartColumn aria-hidden="true" className="h-4 w-4" /></a>
    </Button>
  </HoverTooltip>
}

const STATUSES = ["not_published", "published", "started", "finished", "withdrawn"]
const time = (iso: string | null) => (iso ? Date.parse(iso) : null)

/** The per-event table: every event of the period with its aggregates, paged, searched and sorted on the server. */
export function EventsTable() {
  const t = useT()
  const columns = (rows: EventAnalyticsRow[] | undefined): Column<EventAnalyticsRow>[] => [
    { key: "name", header: t("admin.platformAnalytics.events.col.name"), sortValue: (row) => row.Name || row.Tag,
      cell: (row) => <Link href={eventHref(row.ID)} className="font-medium text-primary hover:underline">{row.Name || row.Tag}</Link> },
    { key: "status", header: t("admin.platformAnalytics.events.col.status"), sortValue: (row) => row.Status,
      cell: (row) => <EventStatusBadge event={{ LifecycleStatus: row.Status } as Event} /> },
    // Start and finish in one column, as in the list of events.
    { key: "start", header: t("admin.events.col.when"), sortValue: (row) => time(row.StartAt), cell: (row) => <EventWhen t={t} StartAt={row.StartAt} FinishAt={row.FinishAt} /> },
    { key: "participants", header: t("admin.platformAnalytics.events.col.participants"), numeric: true, sortValue: (row) => row.Participants, cell: (row) => formatCount(row.Participants) },
    { key: "teams", optional: true, header: t("admin.platformAnalytics.events.col.teams"), numeric: true, sortValue: (row) => row.Teams, cell: (row) => formatCount(row.Teams) },
    { key: "solves", header: t("admin.platformAnalytics.events.col.solves"), numeric: true, sortValue: (row) => row.Solves, cell: (row) => formatCount(row.Solves) },
    { key: "teamsSolved", header: t("admin.platformAnalytics.events.col.completion"), numeric: true, sortValue: (row) => row.TeamsSolved,
      cell: (row) => row.Teams > 0 ? formatPercent(row.CompletionRate) : "–" },
    { key: "duration", optional: true, header: t("admin.platformAnalytics.events.col.duration"), numeric: true,
      cell: (row) => <span className="whitespace-nowrap">{formatDuration(row.DurationSeconds)}</span> },
    // Drawn only when the server counts them for this person.
    ...(rows?.some((row) => row.FairPlayFindings != null) ? [{ key: "fairPlay", header: t("admin.platformAnalytics.events.col.fairPlay"), numeric: true,
      cell: (row: EventAnalyticsRow) => row.FairPlayFindings == null ? null : <Link href={eventHref(row.ID)} className="text-primary hover:underline">{formatCount(row.FairPlayFindings)}</Link> }] : []),
  ]
  return <PagedTable<EventAnalyticsRow> section="events" path="table" columns={columns} rowKey={(row) => row.ID} title={t("admin.platformAnalytics.events.table.title")} hint={t("admin.platformAnalytics.events.table.hint")}
    filters={[{ key: "status", label: t("admin.platformAnalytics.events.col.status"), type: "choice", ops: ["in"], options: STATUSES.map((value) => ({ value, label: t(`admin.events.lifecycle.${value}`) })) }]}
    actions={({ loading, error, empty, params }) => <CsvExportButton section="events" table="events" params={params} disabled={loading || !!error || empty} />}
    ariaLabel={t("admin.platformAnalytics.events.table.title")} emptyMessage={t("admin.platformAnalytics.events.table.empty")} notFoundMessage={t("admin.platformAnalytics.events.table.notFound")} errorMessage={t("admin.platformAnalytics.events.table.error")}
    searchLabel={t("admin.platformAnalytics.events.table.search")} actionsLabel={t("admin.platformAnalytics.events.col.analytics")} rowActions={(row) => <EventAnalyticsLink tag={row.Tag} />} defaultSort={{ field: "start", direction: "desc" }} />
}
