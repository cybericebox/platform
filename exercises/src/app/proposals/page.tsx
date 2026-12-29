"use client"

import { useT } from "@/i18n/useT"
import { Suspense, useMemo, useState, useLayoutEffect } from "react"
import Link from "next/link"
import { approveProposal, listProposals, rejectProposal, type Proposal, type ProposalStatus } from "@/api/exercises/proposals"
import { useExerciseAccess } from "@/components/shell/AccessContext"
import { NoAccessScreen } from "@/components/shell/NoAccessScreen"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Field } from "@/components/ui/form-field"
import { LoadingArea } from "@/components/ui/spinner"
import { Badge, type BadgeTone } from "@/components/ui/badge"
import { PageHeader } from "@/components/ui/page-header"
import type { FilterBag, FilterDef, FilterOption } from "@ui/table/filters"
import { IndexTable } from "@ui/table/IndexTable"
import { localFacets, localPage, matchChoice, type LocalSpec } from "@ui/table/localList"
import { useIndexList, type ColumnDef } from "@ui/table/useIndexList"
import { Textarea } from "@ui/controls/textarea"
import { toast } from "@/components/ui/toast"
import { toastApiError } from "@/components/ui/toastApiError"
import { ERR_EXERCISE_EXISTS, exerciseErrorCode, exerciseErrorMessage } from "@/lib/exerciseErrors"
import { exerciseHref } from "@/lib/exerciseRoutes"
import { formatExerciseDateTime } from "@/lib/exerciseStatus"

const STATUSES: ProposalStatus[] = ["pending", "approved", "rejected"]

function ApproveDialog({ proposal, onClose, onDone }: { proposal: Proposal; onClose: () => void; onDone: (proposal: Proposal) => void }) {
  const t = useT()
  const [name, setName] = useState(proposal.ExerciseName)
  const [note, setNote] = useState("")
  const [busy, setBusy] = useState(false)
  const [nameError, setNameError] = useState<string | null>(null)
  const [touched, setTouched] = useState(false)
  const nameValid = name.trim().length >= 3 && name.trim().length <= 50

  async function approve() {
    setNameError(null)
    setBusy(true)
    try {
      const approved = await approveProposal(proposal.ID, { Name: name, Note: note })
      onDone(approved)
    } catch (error) {
      // The name is taken in the catalog (a unique-name violation answers 40903).
      if (exerciseErrorCode(error) === ERR_EXERCISE_EXISTS) setNameError(t("exercises.err.nameExists"))
      else if (exerciseErrorCode(error) === 20908) setNameError(t("admin.ex.err.nameInvalid"))
      else toastApiError(error, () => void approve())
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose() }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("exercises.proposals.approveTitle")}</DialogTitle>
          <DialogDescription>{t("exercises.proposals.approveDescription")}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <Field label={t("exercises.proposals.name")} required error={nameError ?? (touched && !nameValid ? t("admin.ex.err.nameInvalid") : undefined)}>
            {(control) => <Input {...control} value={name} onChange={(event) => { setName(event.target.value); setNameError(null) }} onBlur={() => setTouched(true)} disabled={busy} />}
          </Field>
          <div className="space-y-1">
            <Label htmlFor="approve-note">{t("exercises.proposals.decisionNote")}</Label>
            <Textarea id="approve-note" rows={2} value={note} onChange={(event) => setNote(event.target.value)} disabled={busy} />
          </div>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}>{t("admin.exPage.dialog.cancel")}</Button>
          <Button type="button" busy={busy} busyLabel={t("exercises.proposals.approving")} disabled={!nameValid} onClick={() => void approve()}>{t("exercises.proposals.approve")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function RejectDialog({ proposal, onClose, onDone }: { proposal: Proposal; onClose: () => void; onDone: (proposal: Proposal) => void }) {
  const t = useT()
  const [note, setNote] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  async function reject() {
    setBusy(true)
    setError("")
    try {
      onDone(await rejectProposal(proposal.ID, note))
    } catch (cause) {
      setError(exerciseErrorMessage(cause))
    } finally {
      setBusy(false)
    }
  }

  return (
    <ConfirmDialog open onCancel={onClose} tone="danger" busy={busy} error={error}
      title={t("exercises.proposals.rejectTitle")} description={`${proposal.ExerciseName} · ${proposal.EventName}`}
      cancelLabel={t("admin.exPage.dialog.cancel")} confirmLabel={t("exercises.proposals.reject")} busyLabel={t("exercises.proposals.rejecting")} onConfirm={() => void reject()}>
      <div className="space-y-1">
        <Label htmlFor="reject-note">{t("exercises.proposals.rejectNote")}</Label>
        <Textarea id="reject-note" rows={3} value={note} onChange={(event) => setNote(event.target.value)} disabled={busy} />
      </div>
    </ConfirmDialog>
  )
}

const IDENTITY = "module"
const KEYS = [{ key: IDENTITY, width: 240 }, { key: "catalog", width: 140 }, { key: "event", width: 150 }, { key: "by", width: 140 }, { key: "note", width: 160 }, { key: "status", width: 120 }, { key: "proposed", width: 140 }, { key: "decided", width: 140 }]
const HIDDEN = ["decided"]
const TONE: Record<ProposalStatus, BadgeTone> = { pending: "warn", approved: "ok", rejected: "muted" }
const time = (iso: string | null) => (iso ? Date.parse(iso) : 0)

/** The proposals are few and come whole: search, filters, sort and pages are done here. */
const SPEC: LocalSpec<Proposal> = {
  search: (item) => `${item.ExerciseName} ${item.EventName} ${item.ProposedByName}`,
  sort: { module: (item) => item.ExerciseName, event: (item) => item.EventName, by: (item) => item.ProposedByName, status: (item) => STATUSES.indexOf(item.Status), proposed: (item) => time(item.ProposedAt), decided: (item) => time(item.DecidedAt) },
  match: { status: (item, cond) => matchChoice([item.Status], cond), event: (item, cond) => matchChoice([item.EventID], cond) },
}
// The page opens on what waits for a decision.
const PENDING: FilterBag = { status: { op: "in", v: ["pending"] } }
// The rows and the filter counts ask together: they share the reads on their way, nothing is kept after them.
let reading: Promise<Proposal[]> | null = null
const readAll = () => reading ??= Promise.all(STATUSES.map((status) => listProposals(status))).then((lists) => lists.flat()).finally(() => { reading = null })

function Proposals({ canDecide }: { canDecide: boolean }) {
  const t = useT()
  const [approving, setApproving] = useState<Proposal | null>(null)
  const [rejecting, setRejecting] = useState<Proposal | null>(null)
  const [approved, setApproved] = useState<Proposal | null>(null)
  const [events, setEvents] = useState<FilterOption[]>([])
  const defs = useMemo<FilterDef[]>(() => [
    { key: "status", label: t("exercises.proposals.status"), type: "choice", ops: ["in"], options: STATUSES.map((value) => ({ value, label: t(`exercises.proposals.status.${value}`) })) },
    { key: "event", label: t("exercises.proposals.col.event"), type: "choice", ops: ["in"], options: events },
  ], [t, events])
  const list = useIndexList<Proposal>({
    table: "catalog.proposals", columns: KEYS, hidden: HIDDEN, identity: IDENTITY, defs, defaultSort: { key: "proposed", dir: "desc" }, defaultBag: PENDING, rowId: (item) => item.ID,
    fetch: async (query) => {
      const all = await readAll()
      setEvents([...new Map(all.map((item) => [item.EventID, item.EventName]))].map(([value, label]) => ({ value, label: label || value })))
      return localPage(all, query, SPEC)
    },
  })
  // Set unless the address names its own filter.
  // Before the first paint: the chip is there with the page, not after it.
  useLayoutEffect(() => {
    if (!new URLSearchParams(window.location.search).has("f.status")) list.setBag(PENDING)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on mount
  }, [])
  const date = (iso: string | null) => iso ? <time dateTime={iso}>{formatExerciseDateTime(iso)}</time> : "—"
  const cells: Record<string, Omit<ColumnDef<Proposal>, "key" | "width">> = {
    module: { label: t("exercises.proposals.col.exercise"), sort: "module", cell: (item) => <Link href={exerciseHref(item.ExerciseID)} className="ib-table__name block truncate hover:underline" data-overflow-tip={item.ExerciseName}>{item.ExerciseName}</Link> },
    catalog: { label: t("exercises.proposals.col.catalog"), cell: (item) => item.CatalogExerciseID ? <Link href={exerciseHref(item.CatalogExerciseID)} className="text-primary hover:underline">{t("exercises.proposals.openCatalog")}</Link> : "—" },
    event: { label: t("exercises.proposals.col.event"), sort: "event", cell: (item) => <span data-overflow-tip={item.EventName}>{item.EventName}</span> },
    by: { label: t("exercises.proposals.col.by"), sort: "by", cell: (item) => item.ProposedByName || "—" },
    note: { label: t("exercises.proposals.col.note"), cell: (item) => { const note = [item.Note, item.DecisionNote && t("exercises.proposals.decisionNoteLine", { note: item.DecisionNote })].filter(Boolean).join(" · "); return <span data-overflow-tip={note}>{note || "—"}</span> } },
    status: { label: t("exercises.proposals.status"), sort: "status", cell: (item) => <Badge tone={TONE[item.Status]}>{t(`exercises.proposals.status.${item.Status}`)}</Badge> },
    proposed: { label: t("exercises.proposals.col.at"), sort: "proposed", firstDesc: true, dim: true, cell: (item) => date(item.ProposedAt) },
    decided: { label: t("exercises.proposals.col.decided"), sort: "decided", firstDesc: true, dim: true, cell: (item) => date(item.DecidedAt) },
  }

  return <div className="ib-index">
    <PageHeader title={t("exercises.nav.proposals")} help={t("exercises.proposals.help")} onTitleLine="always" />
    {approved?.CatalogExerciseID && (
      <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-[var(--ib-ok-bg)] px-3.5 py-2.5 text-sm text-[var(--ib-ok)]">
        <span>{t("exercises.proposals.approved", { name: approved.ExerciseName })}</span>
        <Link href={exerciseHref(approved.CatalogExerciseID)} className="font-medium underline underline-offset-2">{t("exercises.proposals.openCatalog")}</Link>
      </div>
    )}
    <IndexTable<Proposal> bare list={list} columns={KEYS.map((column) => ({ ...column, ...cells[column.key] }))} identity={IDENTITY} title={t("exercises.nav.proposals")} rowId={(item) => item.ID} rowLabel={(item) => item.ExerciseName}
      defs={defs} facets={async (def, others) => localFacets(await readAll(), def, others, SPEC)}
      searchLabel={t("exercises.proposals.search")} emptyLabel={t("ui.table.nothingFound")} emptyInitialLabel={t("exercises.proposals.empty.pending")} errorLabel={t("exercises.proposals.loadError")}
      actionsLabel={t("exercises.proposals.col.actions")} actionsWidth={190}
      rowActions={canDecide ? (item) => item.Status === "pending" && <span className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={() => setRejecting(item)}>{t("exercises.proposals.reject")}</Button>
        <Button type="button" onClick={() => setApproving(item)}>{t("exercises.proposals.approve")}</Button>
      </span> : undefined} />
    {approving && <ApproveDialog proposal={approving} onClose={() => setApproving(null)}
      onDone={(proposal) => { setApproving(null); setApproved(proposal); reading = null; list.reload(); toast.success(t("exercises.proposals.approvedToast")) }} />}
    {rejecting && <RejectDialog proposal={rejecting} onClose={() => setRejecting(null)}
      onDone={() => { setRejecting(null); reading = null; list.reload(); toast.success(t("exercises.proposals.rejectedToast")) }} />}
  </div>
}

export default function ProposalsPage() {
  const t = useT()
  const { access } = useExerciseAccess()
  if (!access?.IsAdmin) return <NoAccessScreen mode="block" title={t("exercises.proposals.forbidden")} />
  // The decisions need exercises.publish (POST proposals/:id/approve|reject): a read-only admin only reads the list.
  return <Suspense fallback={<LoadingArea className="h-full" label={t("admin.loading")} />}><Proposals canDecide={access.CanPublish} /></Suspense>
}
