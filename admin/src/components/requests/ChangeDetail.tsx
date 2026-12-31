"use client"

import { useCallback, useEffect, useState, type ReactNode } from "react"
import Link from "next/link"
import { getResourceRequest, type ResourceRequestCard } from "@/api/resourceRequests"
import { decideChangeRequest, type Amount } from "@/api/resourceCalendar"
import { ApiError } from "@/api/client"
import { AnalyticsBlock } from "@/components/analytics/AnalyticsBlock"
import { NotFoundBlock } from "@/components/ErrorPage"
import { AllowConflictsDialog, formatWindow } from "@/components/resources/resourceView"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { LoadError } from "@/components/ui/load-error"
import { PageHeader } from "@/components/ui/page-header"
import { LoadingArea } from "@/components/ui/spinner"
import { toast } from "@/components/ui/toast"
import { TableWrap, Th } from "@ui/table/DsTable"
import { Textarea } from "@ui/controls/textarea"
import { localizedError } from "@/i18n/apiError"
import { useT } from "@/i18n/useT"
import { formatBytes, formatCpu } from "@/lib/infrastructureMonitoring"
import { formatDateTime } from "@/lib/locale"
import { CODE_ALREADY_DECIDED, isDoesNotFit } from "@/lib/resourceCalendar"
import { useRole } from "@/lib/useRole"
import { StatusBadge } from "./StatusBadge"

const P = "admin.requests."

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return <div className="min-w-0"><dt className="text-xs text-muted-foreground">{label}</dt><dd className="break-words text-sm text-foreground">{children}</dd></div>
}

const when = (iso: string | null) => formatDateTime(iso, { dateStyle: "short", timeStyle: "short" })

/** A change of an event's reservation: what would change, whether there is room, and the decision. */
export function ChangeDetail({ id }: { id: string }) {
  const t = useT()
  const { can } = useRole()
  const [item, setItem] = useState<ResourceRequestCard | null>(null)
  const [error, setError] = useState<{ cause: unknown } | null>(null)
  const [decision, setDecision] = useState<"approve" | "reject" | null>(null)
  const [conflict, setConflict] = useState(false)
  const [note, setNote] = useState("")
  const [busy, setBusy] = useState(false)
  const [dialogError, setDialogError] = useState("")
  const load = useCallback(async () => {
    try { setItem(await getResourceRequest("reservation_change", id)); setError(null) } catch (cause) { setError({ cause }) }
  }, [id])
  useEffect(() => { queueMicrotask(() => void load()) }, [load])

  async function decide(allowConflicts: boolean) {
    if (!decision) return
    setBusy(true)
    setDialogError("")
    try {
      await decideChangeRequest(id, { Approve: decision === "approve", Note: note.trim(), ...(allowConflicts ? { AllowConflicts: true } : {}) })
      toast.success(t(decision === "approve" ? "admin.resources.requests.approved" : "admin.resources.requests.rejected"))
      setDecision(null)
      setConflict(false)
      await load()
    } catch (err) {
      if (isDoesNotFit(err) && !allowConflicts) setConflict(true)
      else if (err instanceof ApiError && err.code === CODE_ALREADY_DECIDED) {
        toast.error(localizedError(err))
        setDecision(null)
        setConflict(false)
        void load()
      } else setDialogError(localizedError(err))
    } finally {
      setBusy(false)
    }
  }

  if (error && !item && error.cause instanceof ApiError && error.cause.status === 404) return <NotFoundBlock title={t("admin.elevations.notFound")} />
  const crumbs = (label: string) => [{ label: t("admin.nav.elevations"), href: "/laboratory/requests" }, { label }]
  if (!item) return <div className="flex h-full flex-col gap-5"><PageHeader title={t("admin.nav.elevations")} crumbs={crumbs(t("admin.nav.elevations"))} />
    {error ? <LoadError message={t("admin.elevations.error.load")} error={error.cause} onRetry={() => void load()} className="flex-1" /> : <LoadingArea className="flex-1" label={t("admin.loading")} />}</div>

  const pending = item.Status === "pending"
  const mayDecide = can("infrastructure.write")
  const change = item.Change
  const same = t(P + "unchanged")
  const amounts = (now: Amount, asked: Amount | null, pick: "CPUMillicores" | "MemoryBytes", format: (value: number) => string): [string, string] =>
    [format(now[pick]), asked && asked[pick] ? format(asked[pick]) : same]
  const rows: [string, string, string][] = !change ? [] : [
    [t("admin.resources.cpu"), ...amounts(change.CurrentSize, change.Size, "CPUMillicores", formatCpu)],
    [t("admin.resources.memory"), ...amounts(change.CurrentSize, change.Size, "MemoryBytes", formatBytes)],
    ...(change.Dynamic ? [[t(P + "dynamic"), "—", `${formatCpu(change.Dynamic.CPUMillicores)} · ${formatBytes(change.Dynamic.MemoryBytes)}`] as [string, string, string]] : []),
    [t(P + "dates"), formatWindow(change.CurrentFrom, change.CurrentTo), change.WindowStart || change.WindowEnd ? formatWindow(change.WindowStart ?? change.CurrentFrom, change.WindowEnd ?? change.CurrentTo) : same],
  ]
  const room = item.Resources
  const overlaps = room?.Overlaps ?? []
  const columns = [t(P + "parameter"), t(P + "now"), t(P + "asked")]

  return <div className="flex min-h-full flex-col gap-4">
    <PageHeader title={item.SubjectName} crumbs={crumbs(item.SubjectName)} sub={<span className="flex flex-wrap gap-1.5"><StatusBadge status={item.Status} /><Badge size="sm">{t(P + "kind.reservation_change")}</Badge></span>}
      actions={pending && mayDecide ? <>
        <Button type="button" variant="outline" onClick={() => { setNote(""); setDialogError(""); setDecision("reject") }}>{t("admin.elevations.reject.action")}</Button>
        <Button type="button" onClick={() => { setNote(""); setDialogError(""); setDecision("approve") }}>{t("admin.elevations.approve.action")}</Button>
      </> : undefined} />
    {pending && !mayDecide && <p role="status" className="text-sm text-muted-foreground">{t("admin.elevations.noReview")}</p>}

    <AnalyticsBlock title={t(P + "request")}>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 md:grid-cols-4">
        <Fact label={t(P + "col.author")}>{item.RequestedByName || "—"}</Fact>
        <Fact label={t(P + "col.requestedAt")}>{when(item.RequestedAt)}</Fact>
        {!pending && <Fact label={t("admin.elevations.fact.reviewer")}>{item.DecidedByName || "—"}</Fact>}
        {!pending && <Fact label={t("admin.elevations.fact.reviewed")}>{when(item.DecidedAt)}</Fact>}
        <div className="col-span-2 min-w-0 md:col-span-4"><dt className="text-xs text-muted-foreground">{t("admin.elevations.reason")}</dt><dd className="whitespace-pre-wrap break-words text-sm text-foreground">{item.Reason || "—"}</dd></div>
        {item.DecisionNote && <div className="col-span-2 min-w-0 md:col-span-4"><dt className="text-xs text-muted-foreground">{t("admin.elevations.note")}</dt><dd className="whitespace-pre-wrap break-words text-sm text-foreground">{item.DecisionNote}</dd></div>}
      </dl>
    </AnalyticsBlock>

    {change && <AnalyticsBlock title={t(P + "change")}>
      <TableWrap label={t(P + "change")} rows={rows.length} className="ib-table-inset">
        <table aria-label={t(P + "change")} className="ib-table ib-table--cards">
          <thead><tr>{columns.map((column) => <Th key={column}>{column}</Th>)}</tr></thead>
          <tbody>{rows.map(([name, now, asked]) => <tr key={name}>
            <td className="ib-table__primary font-medium">{name}</td><td data-label={columns[1]}>{now}</td><td data-label={columns[2]}>{asked}</td>
          </tr>)}</tbody>
        </table>
      </TableWrap>
    </AnalyticsBlock>}

    {pending && <AnalyticsBlock title={t(P + "room.title")} actions={room && <Badge tone={room.Fits ? "ok" : "danger"}>{t(room.Fits ? "admin.elevations.capacity.fits" : "admin.elevations.capacity.noFit")}</Badge>}>
      {!room ? <p className="text-sm text-muted-foreground">{t(P + "room.unknown")}</p>
        : <dl className="grid grid-cols-2 gap-x-4 gap-y-2 md:grid-cols-4">
          {!room.Fits && <Fact label={t(P + "room.missingCpu")}>{formatCpu(room.MissingCPUMillicores)}</Fact>}
          {!room.Fits && <Fact label={t(P + "room.missingMemory")}>{formatBytes(room.MissingMemoryBytes)}</Fact>}
          {room.UnplacedTeams > 0 && <Fact label={t(P + "room.unplaced")}>{room.UnplacedTeams}</Fact>}
          {room.From && room.To && <Fact label={t(P + "room.when")}>{formatWindow(room.From, room.To)}</Fact>}
          <Fact label={t(P + "room.overlaps")}>{overlaps.length === 0 ? "—" : <span className="flex flex-col">{overlaps.map((one) => one.EventID
            ? <Link key={`${one.EventID}-${one.From}`} href={`/events/detail?id=${encodeURIComponent(one.EventID)}`} className="text-primary hover:underline">{one.EventName}</Link>
            : <span key={`${one.EventName}-${one.From}`}>{one.EventName}</span>)}</span>}</Fact>
        </dl>}
    </AnalyticsBlock>}

    <ConfirmDialog open={decision !== null && !conflict} onCancel={() => { if (!busy) setDecision(null) }} onConfirm={() => void decide(false)} busy={busy} busyLabel={t(decision === "approve" ? "busy.approving" : "busy.rejecting")} error={dialogError}
      tone={decision === "approve" ? "default" : "danger"}
      title={t(decision === "approve" ? "admin.resources.requests.approveTitle" : "admin.resources.requests.rejectTitle", { name: item.SubjectName })}
      description={t(decision === "approve" ? "admin.resources.requests.approveDescription" : "admin.resources.requests.rejectDescription")}
      confirmLabel={t(decision === "approve" ? "admin.elevations.approve.action" : "admin.elevations.reject.action")}>
      <label className="block space-y-1 text-sm font-medium">{t("admin.resources.requests.note")}
        <Textarea rows={3} value={note} onChange={(event) => setNote(event.target.value)} maxLength={500} /></label>
    </ConfirmDialog>
    <AllowConflictsDialog open={decision !== null && conflict} busy={busy} error={dialogError} onCancel={() => { setConflict(false); setDecision(null) }} onConfirm={() => void decide(true)} />
  </div>
}
