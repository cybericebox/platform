"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { Play } from "lucide-react"
import { decideProposal, getProposalChanges, getSharing, takeBackFromAllEvents, type ChangeKind, type Decision, type Proposal, type ProposalChanges, type ProposalStatus, type Sharing } from "@/api/exercises/proposals"
import { getVersion } from "@/api/exercises/versions"
import { Badge, type BadgeTone } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { Field } from "@/components/ui/form-field"
import "@/styles/exercise-general.css"
import "@/styles/proposals.css"
import { LoadError } from "@/components/ui/load-error"
import { LoadingArea } from "@/components/ui/spinner"
import { PageHeader } from "@/components/ui/page-header"
import { toast } from "@/components/ui/toast"
import { Textarea } from "@ui/controls/textarea"
import { exerciseErrorMessage } from "@/lib/exerciseErrors"
import { exerciseHref, testLabStartHref } from "@/lib/exerciseRoutes"
import { formatExerciseDateTime } from "@/lib/exerciseStatus"
import { useT } from "@/i18n/useT"

/** «Returned» is amber (the work goes on); only «Declined» is red. */
export const STATUS_TONE: Record<ProposalStatus, BadgeTone> = { pending: "info", approved: "ok", returned: "warn", rejected: "neutral", withdrawn: "muted" }
export const statusClass = (status: ProposalStatus) => (status === "rejected" ? "text-destructive" : undefined)
const CHANGE: Record<ChangeKind, BadgeTone> = { added: "ok", removed: "muted", changed: "warn" }

/** The page of one proposal for who decides: what changed since the accepted version, earlier rounds, and the decisions
 *  in the header. Nothing here edits the module. */
export function ProposalView({ proposal, canDecide, onDecided }: { proposal: Proposal; canDecide: boolean; onDecided: () => void }) {
  const t = useT()
  const [changes, setChanges] = useState<ProposalChanges | null>(null)
  const [failed, setFailed] = useState<unknown>(null)
  const [attempt, setAttempt] = useState(0)
  const [sharing, setSharing] = useState<Sharing | null>(null)
  const [variantId, setVariantId] = useState<string | null>(null)
  const [versionAt, setVersionAt] = useState<string | null>(proposal.VersionAt ?? null)
  const [deciding, setDeciding] = useState<Decision | null>(null)
  const [note, setNote] = useState("")
  const [missing, setMissing] = useState(false)
  const [closing, setClosing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  useEffect(() => {
    let live = true
    getProposalChanges(proposal.ID).then((found) => { if (live) { setChanges(found); setFailed(null) } }, (cause) => { if (live) setFailed(cause) })
    return () => { live = false }
  }, [proposal.ID, attempt])
  useEffect(() => {
    let live = true
    // Earlier rounds and the test stand are extras: without them the rest is still decided.
    getSharing(proposal.ExerciseID).then((found) => { if (live) setSharing(found) }, () => {})
    getVersion(proposal.ExerciseID, proposal.VersionID).then((version) => { if (live) { setVariantId(version.Variants[0]?.ID ?? null); setVersionAt(version.PublishedAt ?? version.CreatedAt ?? null) } }, () => {})
    return () => { live = false }
  }, [proposal.ID, proposal.ExerciseID, proposal.VersionID])

  const pending = proposal.Status === "pending"
  const needsNote = deciding === "return" || deciding === "reject"
  const history = sharing?.History.filter((round) => round.ID !== proposal.ID && round.Status !== "pending") ?? []
  // Offered on the accepted proposal every event takes now.
  const closable = proposal.Status === "approved" && Boolean(sharing?.CanTakeBack) && sharing?.AllEvents?.VersionID === proposal.VersionID
  async function close() {
    if (!note.trim()) { setMissing(true); return }
    setBusy(true)
    setError("")
    try {
      await takeBackFromAllEvents(proposal.ExerciseID, note)
      toast.success(t("exercises.sharing.takenBack"))
      setSharing((known) => known && { ...known, AllEvents: null, CanTakeBack: false })
      setClosing(false)
    } catch (cause) {
      setError(exerciseErrorMessage(cause))
    } finally {
      setBusy(false)
    }
  }
  async function decide() {
    if (!deciding) return
    if (needsNote && !note.trim()) { setMissing(true); return }
    setBusy(true)
    setError("")
    try {
      await decideProposal(proposal.ID, deciding, note)
      toast.success(t(`exercises.proposals.done.${deciding}`))
      onDecided()
    } catch (cause) {
      setError(exerciseErrorMessage(cause))
      setBusy(false)
    }
  }
  const ask = (decision: Decision) => { setNote(""); setMissing(false); setError(""); setDeciding(decision) }
  const change = (name: string, kind: ChangeKind, detail?: string) => <li key={`${name}-${kind}`} className="flex items-center justify-between gap-3 py-2">
    <span className="min-w-0 break-words">{name}{detail && <span className="text-muted-foreground">: {detail}</span>}</span>
    <Badge tone={CHANGE[kind]}>{t(`exercises.proposals.change.${kind}`)}</Badge>
  </li>
  const askClose = () => { setNote(""); setMissing(false); setError(""); setClosing(true) }
  const noteField = (label: string, required: boolean, missingText: string) => <Field label={label} required={required} error={missing ? missingText : undefined}>
    {(control) => <Textarea {...control} rows={4} value={note} disabled={busy} onChange={(event) => { setNote(event.target.value); setMissing(false) }} />}
  </Field>
  const rows = changes ? [
    ...changes.Card.map((part) => change(t(`exercises.proposals.part.${part}`), "changed")),
    ...changes.Tasks.map((task) => change(t("exercises.proposals.taskNamed", { name: task.Name }), task.Change, task.Fields.map((field) => t(`exercises.proposals.part.${field}`)).join(", "))),
    ...changes.Stand.Devices.map((device) => change(t("exercises.proposals.deviceNamed", { name: device.Name }), device.Change)),
    ...(changes.Stand.Changed && !changes.Stand.Devices.length ? [change(t("exercises.proposals.stand"), "changed")] : []),
  ] : []

  const version = [t("exercises.proposals.versionN", { version: proposal.Version }), versionAt && formatExerciseDateTime(versionAt)].filter(Boolean).join(" · ")
  return <div className="proposal-view">
    <PageHeader title={proposal.ExerciseName} onTitleLine={pending && canDecide ? undefined : "always"}
      crumbs={[{ label: t("exercises.nav.proposals"), href: "/proposals" }, { label: proposal.ExerciseName }]}
      badge={<Badge tone={STATUS_TONE[proposal.Status]} className={statusClass(proposal.Status)}>{t(`exercises.proposals.status.${proposal.Status}`)}</Badge>}
      sub={t("exercises.proposals.meta", { author: proposal.ProposedByName || "—", version, date: formatExerciseDateTime(proposal.ProposedAt) })}
      actions={pending && canDecide ? <>
        <Button type="button" variant="outline" className="text-destructive hover:text-destructive" onClick={() => ask("reject")}>{t("exercises.proposals.reject")}</Button>
        <Button type="button" variant="outline" onClick={() => ask("return")}>{t("exercises.proposals.return")}</Button>
        {proposal.CanAccept !== false && <Button type="button" onClick={() => ask("approve")}>{t("exercises.proposals.approve")}</Button>}
      </> : closable ? <Button type="button" variant="outline" className="text-destructive hover:text-destructive" onClick={askClose}>{t("exercises.sharing.takeBack")}</Button> : undefined} />
    {pending && canDecide && proposal.CanAccept === false && <p className="text-sm text-muted-foreground">{t("exercises.proposals.ownOffer")}</p>}
    <div className="proposal-cards">
      <section className="general-section" aria-labelledby="proposal-module">
        <h2 id="proposal-module" className="general-section-title">{t("exercises.proposals.module")}</h2>
        {proposal.Note && <p className="whitespace-pre-line break-words">{proposal.Note}</p>}
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline"><Link href={exerciseHref(proposal.ExerciseID, proposal.VersionID)}>{t("exercises.proposals.openVersion")}</Link></Button>
          {pending && variantId && <Button asChild variant="outline"><Link href={testLabStartHref(proposal.ExerciseID, proposal.VersionID, variantId)}><Play aria-hidden="true" className="mr-1.5 h-4 w-4" />{t("exercises.proposals.testStand")}</Link></Button>}
        </div>
        {!pending && proposal.DecisionNote && <p className="general-sharing-note whitespace-pre-line break-words">{t("exercises.proposals.decisionNoteLine", { note: proposal.DecisionNote })}</p>}
      </section>
      {/* A decided first version has nothing to compare with, and the call to look through it is over. */}
      {(pending || failed || changes?.Base) && <section className="general-section" aria-labelledby="proposal-changes">
        <h2 id="proposal-changes" className="general-section-title">{changes?.Base ? t("exercises.proposals.changesSince", { version: changes.Base.Version }) : t("exercises.proposals.changes")}</h2>
        {failed ? <LoadError compact message={t("exercises.proposals.changesError")} error={failed} onRetry={() => { setFailed(null); setAttempt((n) => n + 1) }} />
          : !changes ? <LoadingArea className="min-h-24" />
          : !changes.Base ? <p className="text-muted-foreground">{t("exercises.proposals.firstCheck")}</p>
          : rows.length ? <ul className="divide-y divide-border">{rows}</ul>
          : <p className="text-muted-foreground">{t("exercises.proposals.noChanges")}</p>}
      </section>}
      {history.length > 0 && <section className="general-section" aria-labelledby="proposal-history">
        <h2 id="proposal-history" className="general-section-title">{t("exercises.proposals.history")}</h2>
        <ul className="divide-y divide-border">{history.map((round) => <li key={round.ID} className="py-2">
          <p className="flex flex-wrap justify-between gap-x-3"><span>{t(`exercises.proposals.status.${round.Status}`)} · {t("exercises.proposals.versionN", { version: round.Version })}</span><span className="text-xs text-muted-foreground">{[round.DecidedByName, round.DecidedAt && formatExerciseDateTime(round.DecidedAt)].filter(Boolean).join(" · ")}</span></p>
          {round.DecisionNote && <p className="whitespace-pre-line break-words text-muted-foreground">{round.DecisionNote}</p>}
        </li>)}</ul>
      </section>}
    </div>
    {deciding && <ConfirmDialog open tone={deciding === "reject" ? "danger" : "default"} busy={busy} error={error} busyLabel={t(`exercises.proposals.doing.${deciding}`)}
      title={t(`exercises.proposals.ask.${deciding}`)} description={t(`exercises.proposals.askText.${deciding}`)} confirmLabel={t(`exercises.proposals.${deciding}`)}
      onCancel={() => setDeciding(null)} onConfirm={() => void decide()}>
      {noteField(t(`exercises.proposals.note.${deciding}`), needsNote, t("exercises.proposals.noteRequired"))}
    </ConfirmDialog>}
    {closing && <ConfirmDialog open tone="danger" busy={busy} error={error} busyLabel={t("exercises.sharing.takingBack")}
      title={t("exercises.sharing.takeBackTitle")} description={t("exercises.sharing.takeBackText")} confirmLabel={t("exercises.sharing.takeBack")}
      onCancel={() => setClosing(false)} onConfirm={() => void close()}>
      {noteField(t("exercises.proposals.note.reject"), true, t("exercises.proposals.closeReasonRequired"))}
    </ConfirmDialog>}
  </div>
}
