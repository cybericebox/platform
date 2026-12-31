"use client"

import { useEffect, useState, type ReactNode } from "react"
import Link from "next/link"
import { useT } from "@host/i18n/useT"
import { getLocale } from "@host/lib/language"
import { hasCached, useCachedState } from "@host/lib/pageCache"
import { toast } from "@host/components/ui/toast"
import { errorOr } from "@host/i18n/apiError"
import { Badge } from "@host/components/ui/badge"
import { Button } from "@host/components/ui/button"
import { ConfirmDialog } from "@host/components/ui/confirm-dialog"
import { EmptyState } from "@host/components/ui/empty-state"
import { HoverTooltip } from "@host/components/ui/hover-tooltip"
import { LoadError } from "@host/components/ui/load-error"
import { PageHeader } from "@host/components/ui/page-header"
import { PageMenu } from "@host/components/ui/page-menu"
import { LoadingArea } from "@host/components/ui/spinner"
import { cn } from "@host/utils/cn"
import { SelectMenu } from "../../controls/select-menu"
import { TablePagination } from "../../table/table-pagination"
import { BroadcastDelivery, broadcastChannelLabel, broadcastHeading, broadcastStatusLabel, type BroadcastRow } from "./BroadcastsList"

// One broadcast, the same on both panels: the facts, the message as it was sent and every recipient with the outcome.
export type BroadcastView<Audience> = BroadcastRow<Audience> & { FinishedAt?: string | null }
export type DeliveryRow = { DispatchID: string; RecipientUserID: string; RecipientEmail: string; Channel: string; TargetStatus: string; Error: string }
export type DeliveryFilter = "" | "error" | "done" | "waiting"

export type BroadcastDetailSource<Audience, Row extends BroadcastView<Audience>> = {
  id: string
  // The page stands in a panel without page titles: the classes of its frame.
  frame?: string
  listHref: string
  // How the panel writes a moment and a count; the browser's own where it has no rule.
  date?: (iso: string) => string
  count?: (value: number) => string
  // "Copy into a new broadcast", where the composer can be filled from one.
  copyHref?: string
  load: () => Promise<Row>
  // Missing when the person may not stop it.
  cancel?: () => Promise<Row>
  deliveries: (query: { page: number; pageSize: number; status: DeliveryFilter }) => Promise<{ Items?: DeliveryRow[] | null; Total?: number }>
  exportCsv: (status: DeliveryFilter) => Promise<void>
  deliveryStatus: (row: DeliveryRow) => { label: string; tone: "ok" | "danger" | "neutral" }
  audienceLabel: (audience: Audience) => string
  // What stands instead of the page when there is no such broadcast.
  missing: (error: unknown) => ReactNode | null
  preview: (broadcast: Row) => ReactNode
}

const POLL_MS = 5_000
const DELIVERY_STATUSES: DeliveryFilter[] = ["error", "done", "waiting"]

function Deliveries<Audience, Row extends BroadcastView<Audience>>({ source, sending }: { source: BroadcastDetailSource<Audience, Row>; sending: boolean }) {
  const t = useT()
  const { id } = source
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(50)
  const [status, setStatus] = useState<DeliveryFilter>("")
  // The rows stay on screen while another page or filter loads (no blink); only the first load shows the loader.
  const [data, setData] = useCachedState<Awaited<ReturnType<typeof source.deliveries>> | null>(`broadcast:${id}:deliveries:${page}:${pageSize}:${status}`, null, true)
  const [loading, setLoading] = useState(() => !hasCached(`broadcast:${id}:deliveries:${page}:${pageSize}:${status}`))
  const [error, setError] = useState<{ cause: unknown } | null>(null)
  const [reload, setReload] = useState(0)

  useEffect(() => {
    let active = true
    queueMicrotask(() => { if (active) { setLoading(!hasCached(`broadcast:${id}:deliveries:${page}:${pageSize}:${status}`)); setError(null) } })
    source.deliveries({ page, pageSize, status })
      .then((next) => { if (active) setData(next) })
      .catch((cause) => { if (active) setError({ cause }) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the source is rebuilt on every render; the id names it
  }, [id, page, pageSize, status, reload, setData])

  // While the broadcast is still sending, the list refreshes together with its counters.
  useEffect(() => {
    if (!sending) return
    const timer = window.setInterval(() => setReload((n) => n + 1), POLL_MS)
    return () => window.clearInterval(timer)
  }, [sending])

  const rows = data?.Items ?? []
  const total = data?.Total ?? 0
  const firstLoad = data === null
  return (
    <section aria-labelledby="bc-deliveries" className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="bc-deliveries" className="!text-sm font-semibold text-(--ib-body)">{t("ui.notif.broadcast.deliveries")}</h2>
        <div className="flex flex-wrap items-center gap-2">
          <SelectMenu value={status} onChange={(value) => { setStatus(value as DeliveryFilter); setPage(1) }} ariaLabel={t("ui.notif.broadcast.deliveryFilter")} className="min-w-44 text-sm"
            options={[{ value: "", label: t("ui.notif.broadcast.deliveryAll") }, ...DELIVERY_STATUSES.map((value) => ({ value, label: t(`ui.notif.broadcast.delivery.${value}`) }))]} />
          <PageMenu onExport={() => source.exportCsv(status)} />
        </div>
      </div>
      <div className="flex min-h-56 flex-col rounded-md border border-(--ib-line)" aria-busy={loading}>
        {error && firstLoad ? (
          <LoadError message={t("ui.notif.broadcast.loadError")} error={error.cause} compact className="flex-1" onRetry={() => setReload((n) => n + 1)} />
        ) : firstLoad ? (
          <LoadingArea compact className="flex-1" label={t("ui.loading")} />
        ) : rows.length === 0 ? (
          <EmptyState picture={status ? "search" : "table"} className="flex-1" message={t(status ? "ui.notif.broadcast.deliveriesEmptyFiltered" : "ui.notif.broadcast.deliveriesEmpty")}
            action={status ? <Button type="button" variant="outline" onClick={() => { setStatus(""); setPage(1) }}>{t("ui.table.resetFilters")}</Button> : undefined} />
        ) : (
          <div className="ib-table-wrap overflow-auto [container-type:inline-size]">
            <table className={`ib-table ib-table--cards ib-table--rows${loading ? " is-refreshing" : ""}`} aria-label={t("ui.notif.broadcast.deliveries")}>
              <thead>
                <tr>
                  <th scope="col">{t("ui.notif.delivery.recipient")}</th>
                  <th scope="col">{t("ui.notif.delivery.channel")}</th>
                  <th scope="col">{t("ui.notif.delivery.status")}</th>
                  <th scope="col">{t("ui.notif.delivery.error")}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, index) => (
                  <tr key={`${row.DispatchID}-${row.Channel}-${index}`}>
                    <td className="ib-table__primary">{row.RecipientEmail || <span className="font-mono text-xs text-(--ib-dim)">{row.RecipientUserID.slice(0, 8)}</span>}</td>
                    <td data-label={t("ui.notif.delivery.channel")}>{broadcastChannelLabel(row.Channel)}</td>
                    <td><Badge tone={source.deliveryStatus(row).tone}>{source.deliveryStatus(row).label}</Badge></td>
                    <td className="max-w-80" data-label={t("ui.notif.delivery.error")}>{row.Error ? <HoverTooltip text={row.Error} truncated className="max-w-full"><span className="block truncate text-xs text-(--ib-danger)">{row.Error}</span></HoverTooltip> : <span className="text-(--ib-dim)">—</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {error && !firstLoad && <LoadError message={t("ui.notif.broadcast.loadError")} error={error.cause} compact onRetry={() => setReload((n) => n + 1)} />}
      </div>
      <TablePagination page={page} pageSize={pageSize} total={total} busy={loading} unknown={!!error || firstLoad} onPage={setPage} onPageSize={(size) => { setPageSize(size); setPage(1) }} />
    </section>
  )
}

export function BroadcastDetail<Audience, Row extends BroadcastView<Audience>>({ source }: { source: BroadcastDetailSource<Audience, Row> }) {
  const t = useT()
  const { id } = source
  const [broadcast, setBroadcast] = useCachedState<Row | null>(`broadcast:${id}`, null)
  const [error, setError] = useState<{ cause: unknown } | null>(null)
  const [reload, setReload] = useState(0)
  const sending = broadcast?.Status === "sending"
  const [cancelling, setCancelling] = useState(false)
  const [cancelBusy, setCancelBusy] = useState(false)
  const [cancelError, setCancelError] = useState("")
  async function runCancel() {
    setCancelBusy(true)
    setCancelError("")
    try {
      setBroadcast(await source.cancel!())
      setCancelling(false)
      toast.success(t("ui.notif.broadcast.canceled"))
    } catch (err) {
      setCancelError(errorOr(err, t("ui.notif.broadcast.cancel.error")))
    } finally {
      setCancelBusy(false)
    }
  }

  useEffect(() => {
    let cancelled = false
    source.load()
      .then((row) => { if (!cancelled) { setBroadcast(row); setError(null) } })
      .catch((cause) => { if (!cancelled) setError({ cause }) })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the source is rebuilt on every render; the id names it
  }, [id, reload, setBroadcast])

  useEffect(() => {
    if (!sending) return
    const timer = window.setInterval(() => setReload((n) => n + 1), POLL_MS)
    return () => window.clearInterval(timer)
  }, [sending])

  const crumbs = (label: string) => [{ label: t("ui.notif.broadcast.title"), href: source.listHref }, { label }]

  if (error && !broadcast) {
    const missing = source.missing(error.cause)
    return (
      <div className={cn("flex h-full flex-col gap-4", source.frame)}>
        <PageHeader title={t("ui.notif.broadcast.title")} />
        <div className="frost-panel frost-in flex flex-1 flex-col rounded-lg p-8">
          {missing ?? <LoadError message={t("ui.notif.broadcast.loadError")} error={error.cause} className="flex-1" onRetry={() => { setError(null); setReload((n) => n + 1) }} />}
        </div>
      </div>
    )
  }
  if (!broadcast) return <LoadingArea className="frost-panel frost-in h-full rounded-lg" label={t("ui.loading")} />

  const date = source.date ?? ((iso: string) => new Date(iso).toLocaleString(getLocale()))
  const fact = (label: string, value: React.ReactNode) => <div><dt className="text-xs text-(--ib-dim)">{label}</dt><dd className="text-sm text-(--ib-body)">{value}</dd></div>

  return (
    <div className={cn("flex flex-col gap-4", source.frame)}>
    <PageHeader title={broadcastHeading(broadcast)} crumbs={crumbs(broadcastHeading(broadcast))}
      actions={<>
        <Badge tone={broadcast.Status === "done" ? "ok" : broadcast.Status === "failed" ? "danger" : "neutral"}>{broadcastStatusLabel(broadcast.Status)}</Badge>
        {source.copyHref && <Button asChild variant="outline"><Link href={source.copyHref}>{t("ui.notif.broadcast.copy")}</Link></Button>}
        {sending && source.cancel && <Button variant="outline" onClick={() => { setCancelError(""); setCancelling(true) }}>{t("ui.notif.broadcast.cancel")}</Button>}
      </>} />
    <ConfirmDialog open={cancelling} onCancel={() => { if (!cancelBusy) setCancelling(false) }} tone="danger" busy={cancelBusy} busyLabel={t("ui.busy.finishing")} error={cancelError}
      title={t("ui.notif.broadcast.cancel.title")} description={t("ui.notif.broadcast.cancel.body")} confirmLabel={t("ui.notif.broadcast.cancel.confirm")} onConfirm={() => void runCancel()} />
    <div className="frost-panel frost-in rounded-lg p-6">

      <dl className="mb-6 grid grid-cols-2 gap-4 md:grid-cols-4">
        {fact(t("ui.notif.broadcast.channels"), broadcast.Channels.map(broadcastChannelLabel).join(", "))}
        {fact(t("ui.notif.broadcast.col.audience"), source.audienceLabel(broadcast.Audience))}
        {fact(t("ui.notif.broadcast.col.recipients"), (source.count ?? String)(broadcast.RecipientCount))}
        {fact(t("ui.notif.broadcast.col.delivery"), <BroadcastDelivery broadcast={broadcast} count={source.count} />)}
        {fact(t("ui.notif.broadcast.col.author"), broadcast.CreatedByName || "—")}
        {fact(t("ui.notif.broadcast.col.created"), date(broadcast.CreatedAt))}
        {broadcast.FinishedAt && fact(t("ui.notif.broadcast.finished"), date(broadcast.FinishedAt))}
      </dl>

      {source.preview(broadcast)}

      <Deliveries source={source} sending={sending} />
    </div>
    </div>
  )
}
