"use client"

import { useT } from "@/i18n/useT"
import { useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { X } from "lucide-react"
import { EmptySign } from "@ui/controls/empty-sign"

import { deployStatus, destroyDeploy, type DeployListItem, type DeployStatus } from "@/api/exercises/deploy"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { LoadError } from "@/components/ui/load-error"
import { LoadingArea } from "@/components/ui/spinner"
import { exerciseErrorMessage } from "@/lib/exerciseErrors"
import { testLabHref } from "@/lib/exerciseRoutes"
import { useOtherLabsRunning } from "@/lib/useOtherLabsRunning"
import { LEASE_FAST_BELOW_MS, useLeaseClock } from "@/lib/useLeaseClock"
import { useExerciseNames, useVariantNumbers } from "@/lib/useExerciseNames"
import { toast } from "@/components/ui/toast"

/** "1:42" (h:mm, rounded up) while 10 minutes or more are left, "9:41" (m:ss) under that; zero at the end. */
export function timeLeft(expiresAt: string, now: number): string {
  const ms = Math.max(0, new Date(expiresAt).getTime() - now)
  if (ms < LEASE_FAST_BELOW_MS) {
    const seconds = Math.ceil(ms / 1000)
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`
  }
  const minutes = Math.ceil(ms / 60000)
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`
}

type LabState = "starting" | "queued" | "ready" | "failed"

export function labState(status: DeployStatus): LabState {
  if (status.Phase === "Failed" || status.Phase === "Error") return "failed"
  if (status.Ready || status.Phase === "Ready") return "ready"
  return status.Phase === "Queued" || (status.Queue?.Position ?? 0) > 0 ? "queued" : "starting"
}

// The state of every lab of the open window, read again whenever the list is.
function useLabStates(items: DeployListItem[], open: boolean): Record<string, LabState> {
  const [states, setStates] = useState<Record<string, LabState>>({})
  useEffect(() => {
    if (!open) return
    let cancelled = false
    for (const item of items) {
      if (item.Kind === "static" || item.Expired) continue
      void (async () => {
        try {
          const state = labState(await deployStatus(item.DeployID))
          if (!cancelled) setStates((current) => current[item.DeployID] === state ? current : { ...current, [item.DeployID]: state })
        } catch {
          // The row keeps what it said; the next read of the list tries again.
        }
      })()
    }
    return () => { cancelled = true }
  }, [items, open])
  return states
}

/**
 * The person's running test labs: one row per lab (module, variant, state, time left) with the ways to open its test
 * page and to end it. The end is confirmed as a step of this window, never in a window over it. Used by «My stands»
 * and by the "Test" button once the limit of running labs is reached.
 */
export function RunningLabsDialog({ open, items, description, loading = false, error: loadError = null, onRetry, onClose, onEnded, onExpired }: {
  open: boolean
  items: DeployListItem[]
  description?: string
  loading?: boolean
  error?: unknown
  onRetry?: () => void
  onClose: () => void
  /** A lab was ended here. */
  onEnded: (deployId: string) => void
  /** A lab's time ran out while the list was open: refetch the list once. */
  onExpired?: () => void
}) {
  const t = useT()
  const router = useRouter()
  const now = useLeaseClock(items.filter((item) => !item.Expired).map((item) => item.ExpiresAt), open, onExpired)
  const names = useExerciseNames(items.map((item) => item.ExerciseID))
  const variants = useVariantNumbers(items)
  const states = useLabStates(items, open)
  const [ending, setEnding] = useState<DeployListItem | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const closeRef = useRef<HTMLButtonElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)
  const othersRunning = useOtherLabsRunning(ending?.DeployID ?? null, 1)
  const nameOf = (item: DeployListItem) => names[item.ExerciseID] ?? t("admin.exTest.unknownExercise")
  const statusOf = (item: DeployListItem) => {
    if (item.Expired || new Date(item.ExpiresAt).getTime() <= now) return t("admin.exTest.expiredMark")
    const left = t("admin.exTest.left", { time: timeLeft(item.ExpiresAt, now) })
    const state = states[item.DeployID]
    if (!state) return left
    // The time of a lab is counted while it runs: before that only its state is told.
    return state === "ready" ? t("admin.exTest.stateAndTime", { state: t("admin.exTest.state.ready"), time: left }) : t(`admin.exTest.state.${state}`)
  }
  const endingNow = ending !== null
  useEffect(() => { if (endingNow) cancelRef.current?.focus() }, [endingNow])
  const stay = () => { if (!busy) setEnding(null) }
  const close = () => { if (busy) return; setEnding(null); onClose() }

  async function end() {
    if (!ending) return
    setBusy(true)
    setError("")
    try {
      await destroyDeploy(ending.DeployID)
      onEnded(ending.DeployID)
      setEnding(null)
      toast.success(t("exercises.answers.testStopped"))
    } catch (cause) {
      setError(exerciseErrorMessage(cause))
    } finally {
      setBusy(false)
    }
  }

  return <Dialog open={open} onOpenChange={(next) => { if (!next) close() }}>
    <DialogContent className="max-w-lg" {...(description || ending ? {} : { "aria-describedby": undefined })}
      onOpenAutoFocus={(event) => { event.preventDefault(); closeRef.current?.focus() }}
      // Esc leaves the step first; a second one closes the window.
      onEscapeKeyDown={(event) => { if (ending) { event.preventDefault(); stay() } }}>
      {ending ? <>
        <DialogHeader>
          <DialogTitle>{t("admin.exTest.endTitle")}</DialogTitle>
          <p className="truncate text-sm font-medium text-foreground">{nameOf(ending)}</p>
          <DialogDescription>{t(ending.Kind === "static" ? "admin.exTest.endDescriptionStatic" : othersRunning ? "admin.exTest.endDescriptionOthers" : "admin.exTest.endDescription")}</DialogDescription>
        </DialogHeader>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogFooter>
          <Button ref={cancelRef} type="button" variant="outline" disabled={busy} onClick={stay}>{t("admin.exPage.dialog.cancel")}</Button>
          <Button type="button" variant="destructive" busy={busy} busyLabel={t("admin.exTest.ending")} onClick={() => void end()}>{t("admin.exTest.endConfirm")}</Button>
        </DialogFooter>
      </> : <>
        <DialogHeader className="text-left">
          {/* The cross stands on the line of the title, as in the access window. */}
          <div className="flex items-center justify-between gap-3">
            <DialogTitle>{t("admin.exTest.runningTitle")}</DialogTitle>
            <DialogClose asChild>
              <Button ref={closeRef} type="button" variant="ghost" size="icon" className="-my-2 shrink-0" aria-label={t("admin.exTest.runningClose")}><X aria-hidden="true" className="h-4 w-4" /></Button>
            </DialogClose>
          </div>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        {loading ? <div className="flex min-h-32 items-center justify-center"><LoadingArea /></div>
          : loadError ? <div className="flex min-h-32 items-center justify-center"><LoadError compact error={loadError} message={t("admin.exTest.loadError")} onRetry={onRetry} /></div>
          : items.length === 0 ? <div className="flex min-h-32 items-center justify-center"><EmptySign kind="stand" title={t("admin.exTest.none")} hint={t("admin.exTest.noneHint")} /></div>
          : <ul className="space-y-1.5">
            {items.map((item) => {
              const name = nameOf(item)
              const variant = variants[item.DeployID]
              return <li key={item.DeployID} data-lab-state={item.Expired ? "expired" : states[item.DeployID]} className="flex flex-col gap-2 rounded-md border border-border px-3 py-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex min-w-0 items-center gap-2"><span className="truncate text-sm font-medium text-foreground">{name}</span></div>
                  {/* The kind goes on the second line: beside the name it would leave a phone no room for the name. */}
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs tabular-nums text-muted-foreground">
                    <span>{variant ? t("admin.exTest.runningVariant", { variant, status: statusOf(item) }) : statusOf(item)}</span>
                    {item.Kind === "static" && <Badge tone="muted">{t("admin.exTest.kindStatic")}</Badge>}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <Button type="button" variant="outline" aria-label={t("admin.exTest.openLabNamed", { name })}
                    onClick={() => { onClose(); router.push(testLabHref(item.ExerciseID, item.DeployID)) }}>{t("admin.exTest.openShort")}</Button>
                  <Button type="button" variant="outline" aria-label={t("admin.exTest.endLabNamed", { name })}
                    onClick={() => { setError(""); setEnding(item) }}>{t("admin.exTest.endConfirm")}</Button>
                </div>
              </li>
            })}
          </ul>}
      </>}
    </DialogContent>
  </Dialog>
}
