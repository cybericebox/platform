"use client"

import { useT } from "@/i18n/useT"
import { useState } from "react"
import { decideChangeRequest, listChangeRequests, type Amount, type ChangeRequest, type ChangeStatus } from "@/api/resourceCalendar"
import { ApiError } from "@/api/client"
import { Button } from "@/components/ui/button"
import { DataTable, type Column } from "@/components/analytics/DataTable"
import { TimeText } from "@ui/table/DsTable"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { Textarea } from "@ui/controls/textarea"
import { toast } from "@/components/ui/toast"
import { localizedError } from "@/i18n/apiError"
import { t } from "@/i18n/t"
import { formatDateTime } from "@/lib/locale"
import { CODE_ALREADY_DECIDED, formatGBValue, isAmountEmpty, isDoesNotFit } from "@/lib/resourceCalendar"
import { AllowConflictsDialog, Badge, formatWindow, useCalendarResource, type Tone } from "./resourceView"

const STATUSES: ChangeStatus[] = ["pending", "approved", "rejected"]
const STATUS_TONE: Record<ChangeStatus, Tone> = { pending: "warn", approved: "ok", rejected: "muted" }

const gb = (amount: Amount) => t("admin.resources.gb", { gb: formatGBValue(amount.MemoryBytes) })

/** What the request asks for, one line per changed part, against what the reservation has now. */
function Asked({ request }: { request: ChangeRequest }) {
  const t = useT()
  const lines: string[] = []
  if (request.Size && !isAmountEmpty(request.Size)) lines.push(t("admin.resources.requests.askSize", { amount: gb(request.Size), current: gb(request.CurrentSize) }))
  if (request.Dynamic && !isAmountEmpty(request.Dynamic)) lines.push(t("admin.resources.requests.askDynamic", { amount: gb(request.Dynamic) }))
  if (request.WindowStart || request.WindowEnd) lines.push(t("admin.resources.requests.askWindow", { window: formatWindow(request.WindowStart ?? request.CurrentFrom, request.WindowEnd ?? request.CurrentTo), current: formatWindow(request.CurrentFrom, request.CurrentTo) }))
  return <ul className="space-y-0.5">{lines.map((line) => <li key={line}>{line}</li>)}</ul>
}

type Decision = { request: ChangeRequest; approve: boolean }

export function ChangeRequestsTab({ canWrite, version, onDecided }: { canWrite: boolean; version: number; onDecided: () => void }) {
  const t = useT()
  const { data, error, refresh } = useCalendarResource("requests", () => listChangeRequests({}), true, String(version))
  const [decision, setDecision] = useState<Decision | null>(null)
  const [note, setNote] = useState("")
  const [busy, setBusy] = useState(false)
  const [dialogError, setDialogError] = useState("")
  const [needsConflicts, setNeedsConflicts] = useState(false)

  const open = (next: Decision) => { setNote(""); setDialogError(""); setNeedsConflicts(false); setDecision(next) }
  const close = () => { if (!busy) { setDecision(null); setNeedsConflicts(false) } }

  async function decide(allowConflicts: boolean) {
    if (!decision) return
    setBusy(true)
    setDialogError("")
    try {
      await decideChangeRequest(decision.request.ID, { Approve: decision.approve, Note: note.trim(), ...(allowConflicts ? { AllowConflicts: true } : {}) })
      toast.success(t(decision.approve ? "admin.resources.requests.approved" : "admin.resources.requests.rejected"))
      setDecision(null)
      setNeedsConflicts(false)
      await refresh(true)
      onDecided()
    } catch (err) {
      if (isDoesNotFit(err) && !allowConflicts) setNeedsConflicts(true)
      else if (err instanceof ApiError && err.code === CODE_ALREADY_DECIDED) {
        toast.error(localizedError(err))
        setDecision(null)
        setNeedsConflicts(false)
        void refresh(true)
      } else setDialogError(localizedError(err))
    } finally {
      setBusy(false)
    }
  }

  const name = decision ? decision.request.EventName || decision.request.EventTag : ""
  const eventName = (request: ChangeRequest) => request.EventName || request.EventTag
  const statusOf = (request: ChangeRequest) => ({ value: request.Status, label: t(`admin.resources.requests.status.${request.Status}`) })
  const columns: Column<ChangeRequest>[] = [
    { key: "event", header: t("admin.resources.col.event"), sortValue: eventName, cell: (request) => <span className="font-medium text-foreground">{eventName(request)}</span> },
    { key: "requested", header: t("admin.resources.requests.requestedAt"), sortValue: (request) => Date.parse(request.RequestedAt), cell: (request) => <TimeText iso={request.RequestedAt}>{formatDateTime(request.RequestedAt, { dateStyle: "short", timeStyle: "short" })}</TimeText> },
    { key: "asked", header: t("admin.resources.requests.asked"), className: "!whitespace-normal py-1", cell: (request) => <Asked request={request} /> },
    { key: "reason", header: t("admin.resources.requests.reason"), className: "ib-table__dim max-w-xs !whitespace-normal break-words", cell: (request) => request.Reason },
    // Those that wait for a decision come first.
    { key: "status", header: t("admin.resources.col.state"), className: "!whitespace-normal py-1", sortValue: (request) => STATUSES.indexOf(request.Status), filterValues: (request) => [statusOf(request)],
      cell: (request) => <Badge tone={STATUS_TONE[request.Status]}>{statusOf(request).label}</Badge> },
    { key: "note", header: t("admin.resources.requests.note"), className: "ib-table__dim max-w-xs !whitespace-normal break-words", cell: (request) => request.DecisionNote || "—" },
    ...(canWrite ? [{ key: "actions", header: t("admin.resources.col.actions"), cell: (request) => request.Status === "pending" && <span className="inline-flex gap-2">
      <Button type="button" onClick={() => open({ request, approve: true })}>{t("admin.resources.requests.approve")}</Button>
      <Button type="button" variant="outline" onClick={() => open({ request, approve: false })}>{t("admin.resources.requests.reject")}</Button>
    </span> } satisfies Column<ChangeRequest>] : []),
  ]
  return <>
    <DataTable fill columns={columns} rows={data ?? undefined} rowKey={(request) => request.ID} loading={data === null && !error} error={data === null ? error ?? undefined : undefined} onRetry={() => void refresh(true)} ariaLabel={t("admin.resources.tabs.requests")}
      search={{ label: t("admin.resources.requests.search"), text: (request) => `${request.EventName} ${request.EventTag}` }} defaultSort={{ field: "status", direction: "asc" }} emptyMessage={t("admin.resources.requests.empty")} errorMessage={t("admin.resources.requests.loadError")} />
    <ConfirmDialog open={decision !== null && !needsConflicts} onCancel={close} onConfirm={() => void decide(false)} busy={busy} busyLabel={t(decision?.approve ? "busy.approving" : "busy.rejecting")} error={dialogError}
      tone={decision?.approve ? "default" : "danger"}
      title={t(decision?.approve ? "admin.resources.requests.approveTitle" : "admin.resources.requests.rejectTitle", { name })}
      description={t(decision?.approve ? "admin.resources.requests.approveDescription" : "admin.resources.requests.rejectDescription")}
      confirmLabel={t(decision?.approve ? "admin.resources.requests.approve" : "admin.resources.requests.reject")}>
      <label className="block space-y-1 text-sm font-medium">{t("admin.resources.requests.note")}
        <Textarea rows={3} value={note} onChange={(event) => setNote(event.target.value)} maxLength={500} /></label>
    </ConfirmDialog>
    <AllowConflictsDialog open={decision !== null && needsConflicts} busy={busy} error={dialogError} onCancel={() => { setNeedsConflicts(false); setDecision(null) }} onConfirm={() => void decide(true)} />
  </>
}
