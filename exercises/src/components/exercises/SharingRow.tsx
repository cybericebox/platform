"use client"

import { useCallback, useEffect, useState, useRef } from "react"
import { CalendarDays } from "lucide-react"
import { getSharing, takeBackFromAllEvents, withdrawProposal, type Sharing } from "@/api/exercises/proposals"
import { ApiError } from "@/api/client"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { toast } from "@/components/ui/toast"
import { exerciseErrorMessage } from "@/lib/exerciseErrors"
import { formatExerciseDateTime } from "@/lib/exerciseStatus"
import { LoadError } from "@/components/ui/load-error"
import { useT } from "@/i18n/useT"
import { ProposeDialog } from "./ProposeDialog"

/**
 * «All events» among those the module is opened to: a wide recipient, given only after a check. Its state, what came
 * back from the reviewer, and the author's steps. Read for the owner and for who decides; others get no row.
 */
export function SharingRow({ moduleId, version, onClosed }: { moduleId: string; version: number; /** The module was taken back from all events: what the page says about it has changed. */ onClosed?: () => void }) {
  const t = useT()
  const [read, setRead] = useState<{ id: string; sharing: Sharing } | null>(null)
  const [asking, setAsking] = useState<"propose" | "takeBack" | "withdraw" | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [failed, setFailed] = useState<unknown>(null)

  // An answer that comes after the row is gone changes nothing.
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  const load = useCallback(() => Promise.resolve().then(() => getSharing(moduleId)).then(
    (sharing) => { if (!alive.current) return; setFailed(null); if (sharing) setRead({ id: moduleId, sharing }) },
    // Not theirs to read, or no such thing on this server: no row.
    (cause) => { if (alive.current) setFailed(cause instanceof ApiError && (cause.status === 403 || cause.status === 404) ? null : cause) }), [moduleId])
  useEffect(() => { void load() }, [load, version])

  const sharing = read && read.id === moduleId ? read.sharing : null
  if (!sharing) return failed ? <div className="general-sharing"><LoadError compact message={t("exercises.sharing.loadError")} error={failed} onRetry={() => { setFailed(null); void load() }} /></div> : null
  const { AllEvents: open, Open: waiting } = sharing
  const last = sharing.History[0]
  const answered = !waiting && (last?.Status === "returned" || last?.Status === "rejected") ? last : null
  // A version is told as the history tells it: its number and its date.
  const named = (number: number, at?: string | null) => at ? `${number} · ${formatExerciseDateTime(at)}` : number
  const state = answered ? t(`exercises.sharing.${answered.Status as "returned" | "rejected"}`)
    : waiting ? t("exercises.sharing.waiting", { version: named(waiting.Version, waiting.VersionAt) })
    : open ? t("exercises.sharing.open", { version: named(open.Version, open.VersionAt) })
    : t("exercises.sharing.closed")
  const action = answered ? t("exercises.sharing.again") : open?.Behind ? t("exercises.sharing.newer") : t("exercises.sharing.publish")

  async function withdraw() {
    if (!waiting) return
    setBusy(true)
    setError("")
    try {
      await withdrawProposal(waiting.ID)
      setAsking(null)
      toast.success(t("exercises.sharing.withdrawn"))
      await load()
    } catch (cause) {
      setError(exerciseErrorMessage(cause))
    } finally {
      setBusy(false)
    }
  }
  async function takeBack() {
    setBusy(true)
    setError("")
    try {
      await takeBackFromAllEvents(moduleId)
      setAsking(null)
      toast.success(t("exercises.sharing.takenBack"))
      onClosed?.()
      await load()
    } catch (cause) {
      setError(exerciseErrorMessage(cause))
    } finally {
      setBusy(false)
    }
  }

  return <div className="general-sharing">
    <div className="general-sharing-row">
      <span className="general-sharing-icon" aria-hidden="true"><CalendarDays className="h-4 w-4" /></span>
      <span className="min-w-0">
        <span className="block text-sm font-medium text-foreground">{t("exercises.sharing.allEvents")}</span>
        {/* returned work goes on (amber); only a refusal is red */}
        <span className={!answered ? "block text-xs text-muted-foreground" : answered.Status === "rejected" ? "block text-xs font-medium text-destructive" : "block text-xs font-medium text-[var(--ib-warn)]"}>{state}</span>
      </span>
    </div>
    {answered && answered.DecisionNote && <div className="general-sharing-note">
      <p className="whitespace-pre-line">{answered.DecisionNote}</p>
      {answered.DecidedByName && <p className="text-xs text-muted-foreground">{t("exercises.sharing.checkedBy", { name: answered.DecidedByName })}</p>}
    </div>}
    {open?.Behind && !waiting && !answered && <p className="text-xs text-muted-foreground">{t("exercises.sharing.behind", { seen: named(open.Version, open.VersionAt), latest: named(open.LatestVersion, open.LatestVersionAt) })}</p>}
    {sharing.CanPropose && !waiting && <Button type="button" variant="outline" className="w-full" onClick={() => setAsking("propose")}>{action}</Button>}
    {waiting && sharing.CanWithdraw && <Button type="button" variant="outline" className="w-full" onClick={() => { setError(""); setAsking("withdraw") }}>{t("exercises.sharing.withdraw")}</Button>}
    {open && sharing.CanTakeBack && <Button type="button" variant="outline" className="w-full" onClick={() => { setError(""); setAsking("takeBack") }}>{t("exercises.sharing.takeBack")}</Button>}
    {asking === "propose" && <ProposeDialog exerciseId={moduleId} onClose={() => setAsking(null)} onProposed={() => { setAsking(null); void load() }} />}
    <ConfirmDialog open={asking === "withdraw"} busy={busy} busyLabel={t("exercises.sharing.withdrawing")} error={error}
      title={t("exercises.sharing.withdrawTitle")} description={t("exercises.sharing.withdrawText")} confirmLabel={t("exercises.sharing.withdraw")}
      onCancel={() => setAsking(null)} onConfirm={() => void withdraw()} />
    <ConfirmDialog open={asking === "takeBack"} tone="danger" busy={busy} busyLabel={t("exercises.sharing.takingBack")} error={error}
      title={t("exercises.sharing.takeBackTitle")} description={t("exercises.sharing.takeBackText")} confirmLabel={t("exercises.sharing.takeBack")}
      onCancel={() => setAsking(null)} onConfirm={() => void takeBack()} />
  </div>
}
