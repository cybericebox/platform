"use client"

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { useT } from "@host/i18n/useT"
import { tPlural } from "@host/i18n/plural"
import { errorOr } from "@host/i18n/apiError"
import { Badge } from "@host/components/ui/badge"
import { Button } from "@host/components/ui/button"
import { ConfirmDialog } from "@host/components/ui/confirm-dialog"
import { EmptyState } from "@host/components/ui/empty-state"
import { HoverTooltip } from "@host/components/ui/hover-tooltip"
import { LoadError } from "@host/components/ui/load-error"
import { LoadingArea } from "@host/components/ui/spinner"
import { toast } from "@host/components/ui/toast"
import { cn } from "@host/utils/cn"
import { Details } from "../../page/Details"
import { shortDateTime } from "../../table/shortDate"
import { IndexTable } from "../../table/IndexTable"
import { useIndexList, type ColumnDef, type IndexList, type ListQuery } from "../../table/useIndexList"
import { appendChosen, chosen, isComplete, type FilterDef } from "../../table/filters"

// The sending journal, the same on both panels: who was sent what, how each channel ended, the details of a record,
// counts in the filters and sending a failed delivery again. A site gives the data, its names of things and its frame.

export type JournalTarget = {
  Channel: string
  Status: string
  Error: string
  Attempts: number
  Transport?: string
  ErrorKind?: string
  ErrorCode?: string
  ReasonCode?: string
  FallbackError?: string
  FallbackReasonCode?: string
  FallbackErrorKind?: string
  FallbackErrorCode?: string
  UpdatedAt: string
}

export type JournalRow = {
  ID: string
  NotificationType: string
  Status: string
  Targets?: JournalTarget[] | null
  CreatedAt: string
  RecipientEmail?: string
}

// The address the message went to: what a channel was sent to says more than what the record was made with.
const addressOf = (row: JournalRow) => (row.Targets as ({ Recipient?: string }[] | null | undefined))?.find((target) => target.Recipient?.includes("@"))?.Recipient || row.RecipientEmail || ""

/** A journal error as a person reads it; technical is the server's own text behind it, "" when there is none to add. */
export type JournalError = { text: string; technical: string } | null

export type JournalSource<Row extends JournalRow> = {
  table: string
  scope?: string
  // The page stands in a panel without page titles: the classes of its frame.
  frame?: string
  list: (params: URLSearchParams) => Promise<{ Items?: Row[] | null; Total?: number }>
  facets: (params: URLSearchParams) => Promise<Record<string, number> | null>
  types: string[]
  typeLabel: (type: string) => string
  isTest: (type: string) => boolean
  transports: string[]
  transportLabel: (transport: string) => string
  channelLabel: (channel: string) => string
  errorView: (reason: string | undefined, kind: string | undefined, code: string | undefined, raw: string | undefined) => JournalError
  recipient: (row: Row, list: IndexList<Row>) => ReactNode
  detailRecipient: (row: Row) => ReactNode
  // What else a record leads to (the broadcast it belongs to).
  detailMore?: (row: Row) => ReactNode
  // A row lists every channel with its outcome and why it failed; otherwise it names the channels, says once how the
  // record ended, and why is under the pointer and in the details.
  rowErrors?: boolean
  // The record again, with its targets; without it the row of the list is shown.
  detail?: (id: string) => Promise<Row>
  // A record to open at once (a link from elsewhere).
  openID?: () => string | null
  // Columns after the recipient and filters after the common ones that only this site has.
  columns?: ColumnDef<Row>[]
  filters?: FilterDef[]
  searchLabel?: string
  // What an empty journal says here, when the site has more to add.
  empty?: string
  selectable: (row: Row) => boolean
  // Absent: the person may not send.
  resend?: (ids: string[]) => Promise<{ Results?: { Ok: boolean }[] | null }>
  resendLimit: number
}

const STATUSES = ["pending", "started", "done"]
const CHANNELS = ["email", "in_app"]
const RESULTS = ["done", "error", "deferred", "skipped"]
const TONES: Record<string, "ok" | "danger" | "info"> = { done: "ok", error: "danger", deferred: "info", started: "info" }
// Not sent on purpose or put off: a reason to read, not a failure.
const isQuiet = (status: string) => status === "deferred" || status === "skipped"
const dayAfter = (date: string) => new Date(new Date(`${date}T00:00:00`).getTime() + 86400e3).toISOString()

// Just after the newest record of a first page, and never before now: nothing already shown can fall out.
const heldAt = (rows?: JournalRow[] | null) => new Date(Math.max(Date.now(), ...(rows ?? []).map((row) => Date.parse(row.CreatedAt) || 0)) + 1000).toISOString()

/** The filters of the journal as the API reads them; the list adds paging and order, the counts the field. */
function filterParams(query: { search: string; bag: ListQuery["bag"] }): URLSearchParams {
  const p = new URLSearchParams()
  for (const key of ["type", "status", "event", "channel", "result", "transport", "user"]) appendChosen(p, key, query.bag)
  const recipient = query.search || chosen(query.bag, "recipient")[0]
  if (recipient) p.set("recipient", recipient)
  const period = query.bag.period
  if (isComplete(period)) {
    const [a = "", b = ""] = period.v
    if (period.op !== "before" && a) p.set("from", new Date(`${a}T00:00:00`).toISOString())
    if (period.op === "before" && a) p.set("to", dayAfter(a))
    if (period.op === "between" && b) p.set("to", dayAfter(b))
  }
  return p
}

// How a record ended: a failed, skipped or put off channel names it, whatever the queue says about the record itself.
export function outcomeOf(row: JournalRow): { status: string; target?: JournalTarget } {
  const target = ["error", "skipped", "deferred"].map((status) => row.Targets?.find((one) => one.Status === status)).find(Boolean)
  return target ? { status: target.Status, target } : { status: row.Status }
}

function StatusTag({ status }: { status: string }) {
  const t = useT()
  return <Badge tone={TONES[status] ?? "neutral"}>{t(`ui.notif.journal.status.${status}`)}</Badge>
}


// The error of a details card: the human line, the raw text under «Technical details».
function ErrorBlock({ label, view, tone }: { label: string; view: JournalError; tone: string }) {
  const t = useT()
  if (!view) return null
  return <div className="mt-1 text-xs">
    <div className={tone}>{label}: {view.text}</div>
    {view.technical && <details className="mt-0.5 text-(--ib-dim)">
      <summary className="cursor-pointer">{t("ui.notif.journal.technical")}</summary>
      <pre className="mt-1 whitespace-pre-wrap break-words font-mono">{view.technical}</pre>
    </details>}
  </div>
}

export function DispatchJournal<Row extends JournalRow>({ source }: { source: JournalSource<Row> }) {
  const t = useT()
  const defs = useMemo<FilterDef[]>(() => [
    { key: "type", label: t("ui.notif.journal.type"), type: "choice", ops: ["in"], options: source.types.map((value) => ({ value, label: source.typeLabel(value) })) },
    { key: "status", label: t("ui.notif.journal.col.status"), type: "choice", ops: ["in"], options: STATUSES.map((value) => ({ value, label: t(value === "done" ? "ui.notif.journal.status.finished" : `ui.notif.journal.status.${value}`) })) },
    { key: "result", label: t("ui.notif.journal.result"), type: "choice", ops: ["in"], options: RESULTS.map((value) => ({ value, label: t(`ui.notif.journal.result.${value}`) })) },
    { key: "channel", label: t("ui.notif.journal.channel"), type: "choice", ops: ["in"], options: CHANNELS.map((value) => ({ value, label: source.channelLabel(value) })) },
    { key: "transport", label: t("ui.notif.journal.transport"), type: "choice", ops: ["in"], options: source.transports.map((value) => ({ value, label: source.transportLabel(value) })) },
    ...(source.filters ?? []),
    { key: "period", label: t("ui.notif.journal.col.created"), type: "date" },
  ], [t, source])

  // All columns fit a 1440 screen; a site with a column of its own gives it the room from these.
  const widths = source.columns?.length ? { type: 180, recipient: 150, email: 200, delivery: 240, status: 120, created: 150 } : { type: 210, recipient: 180, email: 230, delivery: 260, status: 130, created: 160 }
  const channelsKey = source.rowErrors ? "delivery" : "channel"
  const list = useIndexList<Row>({
    table: source.table, scope: source.scope, identity: "type", defs, defaultSort: { key: "created", dir: "desc" },
    columns: [{ key: "type", width: widths.type }, { key: "recipient", width: widths.recipient }, { key: "email", width: widths.email }, ...(source.columns ?? []), { key: channelsKey, width: widths.delivery }, { key: "status", width: widths.status }, { key: "created", width: widths.created }],
    rowId: (row) => row.ID, selectable: source.selectable, selectLimit: source.resendLimit,
    cursor: true,
    fetch: async (query: ListQuery) => {
      const p = filterParams(query)
      p.set("page", String(query.page))
      p.set("pageSize", String(query.pageSize))
      p.set("sortBy", query.sortBy)
      p.set("sortDir", query.sortDir)
      // The server pages this journal by numbers. Past the first page the reading is held to the records that existed
      // when it was left, so new ones do not push the page being read.
      const until = query.cursor
      if (until && !(p.get("to") && p.get("to")! < until)) p.set("to", until)
      const answer = await source.list(p)
      const more = query.page * query.pageSize < (answer.Total ?? 0)
      return { ...answer, NextCursor: more ? until ?? heldAt(answer.Items) : null }
    },
  })

  const [detail, setDetail] = useState<Row | null>(null)
  const [open, setOpen] = useState(false)
  const [detailError, setDetailError] = useState<{ cause: unknown; id: string } | null>(null)
  const request = useRef(0)
  function openDetail(id: string, row?: Row) {
    const mine = ++request.current
    setDetail(null); setDetailError(null); setOpen(true)
    if (!source.detail) { setDetail(row ?? null); return }
    source.detail(id)
      .then((found) => { if (mine === request.current) setDetail(found) })
      .catch((cause) => { if (mine === request.current) setDetailError({ cause, id }) })
  }
  useEffect(() => {
    const id = source.openID?.()
    if (id) queueMicrotask(() => openDetail(id))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const name = (row: Row) => source.typeLabel(row.NotificationType)
  const columns: ColumnDef<Row>[] = [
    { key: "type", label: t("ui.notif.journal.type"), sort: "type", width: widths.type, cell: (row) => <button type="button" onClick={() => openDetail(row.ID, row)} className="max-w-full truncate text-left font-medium hover:underline focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--ib-action)">{name(row)}{source.isTest(row.NotificationType) && <span className="ml-2"><Badge tone="neutral">{t("ui.notif.journal.testBadge")}</Badge></span>}</button> },
    { key: "recipient", label: t("ui.notif.journal.col.recipient"), sort: "recipient", width: widths.recipient, cell: (row) => source.recipient(row, list) },
    { key: "email", label: t("ui.notif.journal.col.email"), width: widths.email, dim: true, cell: (row) => { const address = addressOf(row); return address ? <span className="block truncate" data-overflow-tip={address}>{address}</span> : "—" } },
    ...(source.columns ?? []),
    { key: "channel", label: t("ui.notif.journal.channel"), width: widths.delivery, cell: (row) => {
      const channels = [...new Set((row.Targets ?? []).map((target) => source.channelLabel(target.Channel)))].join(", ")
      return channels ? <span className="block truncate" data-overflow-tip={channels}>{channels}</span> : "—"
    } },
    { key: "status", label: t("ui.notif.journal.col.status"), sort: "status", width: widths.status, cell: (row) => {
      const { status, target } = outcomeOf(row)
      const view = status !== "done" && target?.Error ? source.errorView(target.ReasonCode, target.ErrorKind, target.ErrorCode, target.Error) : null
      const tag = <StatusTag status={status} />
      return view ? <HoverTooltip text={view.technical ? `${view.text}\n${view.technical}` : view.text} className="max-w-full"><span tabIndex={0}>{tag}</span></HoverTooltip> : tag
    } },
    { key: "created", label: t("ui.notif.journal.col.created"), sort: "created", firstDesc: true, dim: true, width: widths.created, cell: (row) => shortDateTime(row.CreatedAt) },
  ]

  const [resending, setResending] = useState(false)
  const [busy, setBusy] = useState(false)
  const [resendError, setResendError] = useState<string | null>(null)
  async function resend() {
    if (!source.resend) return
    setBusy(true)
    setResendError(null)
    try {
      const ids = [...list.selected]
      const answer = await source.resend(ids)
      const done = (answer.Results ?? []).filter((result) => result.Ok).length
      if (done < ids.length) toast.error(t("ui.notif.journal.resend.partial", { done, skipped: ids.length - done }))
      else toast.success(tPlural("ui.notif.journal.resend.done", done))
      setResending(false); list.setSelected(new Set()); list.reload()
    } catch (error) { setResendError(errorOr(error, t("ui.notif.journal.resend.error"))) } finally { setBusy(false) }
  }

  const details = !open ? null : <Details title={t("ui.notif.journal.details")} meta={detail && `${name(detail)} · ${shortDateTime(detail.CreatedAt)}`} onClose={() => setOpen(false)}>
    {detailError ? <LoadError message={t("ui.notif.journal.loadError")} error={detailError.cause} compact onRetry={() => openDetail(detailError.id)} />
      : !detail ? <LoadingArea compact label={t("ui.loading")} />
        : <div className="space-y-2">
            {source.detailMore?.(detail)}
            <div className="flex flex-wrap gap-1 text-sm"><span className="text-(--ib-dim)">{t("ui.notif.journal.col.recipient")}:</span>{source.detailRecipient(detail)}</div>
            {!detail.Targets || detail.Targets.length === 0 ? <EmptyState picture="list" message={t("ui.notif.journal.noTargets")} /> : detail.Targets.map((target, i) => <div key={`${target.Channel}-${i}`} className="rounded-md border border-(--ib-line) p-3 text-sm">
              <div className="flex items-center justify-between">
                <span className="font-medium">{source.channelLabel(target.Channel)}</span>
                <StatusTag status={target.Status} />
              </div>
              <div className="mt-1 text-xs text-(--ib-dim)">
                {t("ui.notif.journal.attempts", { count: target.Attempts })}
                {!!target.Transport && <> · {t("ui.notif.journal.transportLine", { transport: source.transportLabel(target.Transport) })}</>}
              </div>
              <ErrorBlock label={t("ui.notif.journal.fallback")} view={source.errorView(target.FallbackReasonCode, target.FallbackErrorKind, target.FallbackErrorCode, target.FallbackError)} tone="text-(--ib-dim)" />
              <ErrorBlock label={t(isQuiet(target.Status) ? "ui.notif.journal.reason" : "ui.notif.journal.error")} view={source.errorView(target.ReasonCode, target.ErrorKind, target.ErrorCode, target.Error)} tone={isQuiet(target.Status) ? "text-(--ib-dim)" : "text-(--ib-danger)"} />
            </div>)}
          </div>}
  </Details>

  const bare = source.frame !== undefined
  const title = t("ui.notif.journal.title")
  return <div className={cn("ib-index", source.frame)}>
    {bare && <h1 className="sr-only">{title}</h1>}
    <IndexTable<Row> bare={bare}
      details={details} onRowClick={(row) => openDetail(row.ID, row)} list={list} columns={columns} identity="type" title={title} rowId={(row) => row.ID} rowLabel={name}
      defs={defs} facets={(def) => { const p = filterParams({ search: list.request.search, bag: list.bag }); p.set("field", def.key); return source.facets(p) }}
      searchLabel={source.searchLabel} emptyLabel={t("ui.notif.journal.emptyFiltered")} emptyInitialLabel={source.empty ?? t("ui.notif.journal.empty")} errorLabel={t("ui.notif.journal.loadError")}
      actionsLabel={title} selectable={source.resend ? source.selectable : () => false}
      bulk={source.resend ? <Button type="button" variant="outline" onClick={() => { setResendError(null); setResending(true) }}>{t("ui.notif.journal.resend")}</Button> : undefined}
    />

    <ConfirmDialog open={resending} onCancel={() => { if (!busy) setResending(false) }} busy={busy} busyLabel={t("ui.notif.journal.resend.busy")} error={resendError}
      title={tPlural("ui.notif.journal.resend.title", list.selected.size)} description={t("ui.notif.journal.resend.body")}
      confirmLabel={t("ui.notif.journal.resend.confirm")} onConfirm={() => void resend()} />
  </div>
}
