"use client"

import { useEffect, useMemo, type ReactNode } from "react"
import Link from "next/link"
import { Plus } from "lucide-react"
import { useT } from "@host/i18n/useT"
import { t } from "@host/i18n/t"
import { formatListDateTime } from "@host/lib/locale"
import { Badge } from "@host/components/ui/badge"
import { Button } from "@host/components/ui/button"
import { HoverTooltip } from "@host/components/ui/hover-tooltip"
import { cn } from "@host/utils/cn"
import { IndexTable } from "../../table/IndexTable"
import { useIndexList, type ColumnDef, type ListQuery } from "../../table/useIndexList"
import { chosen, type FilterDef } from "../../table/filters"

// The history of broadcasts, the same on both panels: server paging, sorting, search and the status filter.
export type BroadcastRow<Audience> = {
  ID: string
  Subject: string
  InAppTitle: string
  Channels: string[]
  Audience: Audience
  RecipientCount: number
  SentCount: number
  FailedCount: number
  SkippedCount?: number
  Status: string
  CreatedByName: string
  CreatedAt: string
}

export type BroadcastListQuery = { page: number; pageSize: number; search: string; statuses: string[]; sortBy: string; sortDir: "asc" | "desc" }

export type BroadcastsSource<Audience> = {
  table: string
  scope?: string
  canSend: boolean
  // The page stands in a panel without page titles: the classes of its frame.
  frame?: string
  // The panel has its own name line: it puts the page's name and action there.
  lineAction?: (action: ReactNode) => ReactNode
  statuses: string[]
  list: (query: BroadcastListQuery) => Promise<{ Items?: BroadcastRow<Audience>[] | null; Total?: number }>
  newHref: string
  detailHref: (id: string) => string
  audienceLabel: (audience: Audience) => string
  // Where the panel searches less than the platform does.
  searchLabel?: string
  // Columns off until the person switches them on.
  hidden?: string[]
  // Read the list again every few seconds while a broadcast is still being sent.
  poll?: boolean
  // How the panel writes a count (grouped digits); as it comes where it has no rule.
  count?: (value: number) => string
}

const COLUMNS = [
  { key: "message", width: 300 }, { key: "channels", width: 160 }, { key: "audience", width: 200 }, { key: "recipients", width: 130 },
  { key: "delivery", width: 190 }, { key: "status", width: 140 }, { key: "author", width: 180 }, { key: "created", width: 180 },
]

// In a narrower panel: the whole row fits 1200px.
const NARROW: Record<string, number> = { message: 220, channels: 190, audience: 180, recipients: 120, delivery: 185, status: 116, author: 160, created: 180 }

export function broadcastChannelLabel(channel: string): string {
  const key = `ui.notif.broadcast.channel.${channel}`
  const label = t(key)
  return label === key ? channel : label
}

export function broadcastStatusLabel(status: string): string {
  const key = `ui.notif.broadcast.status.${status}`
  const label = t(key)
  return label === key ? status : label
}

const TONES = { done: "ok", failed: "danger", sending: "info" } as const

/** Subject for an email broadcast, otherwise the in-app title. */
export function broadcastHeading(broadcast: { Subject: string; InAppTitle: string }): string {
  return broadcast.Subject.trim() || broadcast.InAppTitle.trim() || "—"
}

/** Sent / failed of a broadcast; the recipients whose letter was not sent at all are counted apart, when there are any. */
export function BroadcastDelivery({ broadcast, count = String }: { broadcast: { SentCount: number; FailedCount: number; SkippedCount?: number }; count?: (value: number) => string }) {
  const t = useT()
  return <span>
    {count(broadcast.SentCount)} / <span className={broadcast.FailedCount > 0 ? "text-(--ib-danger)" : undefined}>{count(broadcast.FailedCount)}</span>
    {!!broadcast.SkippedCount && <span className="block text-xs text-(--ib-dim)">{t("ui.notif.broadcast.skipped", { count: count(broadcast.SkippedCount) })}</span>}
  </span>
}

export function BroadcastsList<Audience>({ source }: { source: BroadcastsSource<Audience> }) {
  const t = useT()
  type Row = BroadcastRow<Audience>
  const defs = useMemo<FilterDef[]>(() => [
    { key: "status", label: t("ui.notif.broadcast.col.status"), type: "choice", ops: ["in"], options: source.statuses.map((status) => ({ value: status, label: broadcastStatusLabel(status) })) },
  ], [t, source.statuses])
  const list = useIndexList<Row>({
    table: source.table, scope: source.scope, hidden: source.frame === undefined ? source.hidden : [...(source.hidden ?? []), "author"], columns: source.frame === undefined ? COLUMNS : COLUMNS.map((column) => ({ ...column, width: NARROW[column.key] })), identity: "message", defs, defaultSort: { key: "created", dir: "desc" }, rowId: (row) => row.ID,
    fetch: (query: ListQuery) => source.list({ page: query.page, pageSize: query.pageSize, search: query.search, statuses: chosen(query.bag, "status"), sortBy: query.sortBy, sortDir: query.sortDir }),
  })
  const sending = !!source.poll && list.rows.some((row) => row.Status === "sending")
  const { reload } = list
  useEffect(() => {
    if (!sending) return
    const timer = window.setInterval(reload, 3000)
    return () => window.clearInterval(timer)
  }, [sending, reload])

  const count = source.count ?? String
  const columns: ColumnDef<Row>[] = [
    { key: "message", label: t("ui.notif.broadcast.col.message"), sort: "subject", width: 300, cell: (row) => (
      <HoverTooltip text={broadcastHeading(row)} truncated className="max-w-full">
        <Link href={source.detailHref(row.ID)} className="block truncate font-medium text-(--ib-body) hover:underline">{broadcastHeading(row)}</Link>
      </HoverTooltip>
    ) },
    { key: "channels", label: t("ui.notif.broadcast.channels"), sort: "channels", width: 160, phone: "hide", cell: (row) => row.Channels.map(broadcastChannelLabel).join(", ") },
    { key: "audience", label: t("ui.notif.broadcast.col.audience"), sort: "audience", width: 200, phone: "hide", cell: (row) => source.audienceLabel(row.Audience) },
    { key: "recipients", label: t("ui.notif.broadcast.col.recipients"), sort: "recipients", width: 130, floor: 120, cell: (row) => count(row.RecipientCount) },
    { key: "delivery", label: t("ui.notif.broadcast.col.delivery"), sort: "delivered", width: 190, floor: 185, short: (row) => t("ui.table.labelValue", { label: t("ui.notif.broadcast.col.delivery"), value: `${count(row.SentCount)} / ${count(row.FailedCount)}` }), cell: (row) => <BroadcastDelivery broadcast={row} count={source.count} /> },
    { key: "status", label: t("ui.notif.broadcast.col.status"), sort: "status", width: 140, floor: 116, cell: (row) => <Badge tone={TONES[row.Status as keyof typeof TONES] ?? "neutral"}>{broadcastStatusLabel(row.Status)}</Badge> },
    { key: "author", label: t("ui.notif.broadcast.col.author"), sort: "author", width: 180, cell: (row) => row.CreatedByName || "—" },
    { key: "created", label: t("ui.notif.broadcast.col.created"), sort: "created", firstDesc: true, dim: true, width: 180, floor: 178, cell: (row) => formatListDateTime(row.CreatedAt) },
  ]

  const shownColumns = source.frame === undefined ? columns : columns.map((column) => ({ ...column, width: NARROW[column.key] }))

  // In a panel without page titles the page's action stands at the end of the toolbar.
  const bare = source.frame !== undefined
  const send = source.canSend ? <Button asChild><Link href={source.newHref}><Plus aria-hidden="true" className="h-4 w-4" />{t("ui.notif.broadcast.send")}</Link></Button> : undefined

  return (
    <div className={cn("ib-index", source.frame)}>
      {source.lineAction ? source.lineAction(send) : bare && <h1 className="sr-only">{t("ui.notif.broadcast.title")}</h1>}
      <IndexTable<Row> bare={bare}
        list={list} columns={shownColumns} identity="message" title={t("ui.notif.broadcast.title")} rowId={(row) => row.ID} rowLabel={broadcastHeading}
        defs={defs} searchLabel={source.searchLabel ?? t("ui.notif.broadcast.search")} emptyLabel={t("ui.notif.broadcast.emptyFiltered")} emptyInitialLabel={t(source.canSend ? "ui.notif.broadcast.empty" : "ui.notif.broadcast.emptyReadonly")} errorLabel={t("ui.notif.broadcast.loadError")}
        actionsLabel={t("ui.notif.broadcast.col.actions")}
        actions={send} toolbarEnd={bare && !source.lineAction ? send : undefined} emptyAction={send}
      />
    </div>
  )
}
