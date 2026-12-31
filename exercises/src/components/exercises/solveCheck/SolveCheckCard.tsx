"use client"
import "@/styles/solve-check.css"

import { useState } from "react"
import { Check, ChevronDown, Minus, X } from "lucide-react"
import { solveActive, type SolveCheck, type SolveTask } from "@/api/exercises/solveCheck"
import { Button } from "@/components/ui/button"
import { HoverTooltip } from "@/components/ui/hover-tooltip"
import { LoadError } from "@/components/ui/load-error"
import { Spinner } from "@/components/ui/spinner"
import { toast } from "@/components/ui/toast"
import { toastApiError } from "@/components/ui/toastApiError"
import { hasMessage } from "@/i18n/hasMessage"
import { useT } from "@/i18n/useT"
import { getLocale } from "@/lib/language"
import type { SolveCheckRead } from "@/lib/useSolveCheck"
import { cn } from "@/utils/cn"

type T = ReturnType<typeof useT>

const number = (value: number, digits = 0) => value.toLocaleString(getLocale(), { minimumFractionDigits: Math.min(2, digits), maximumFractionDigits: digits })

/** The time, the tokens and the cost, each only when it is known. */
function spent(t: T, { Seconds, Tokens, Cost }: { Seconds?: number; Tokens?: number; Cost?: number }): string {
  return [
    Seconds ? t("exercises.book.duration.minutes", { n: Math.max(1, Math.round(Seconds / 60)) }) : "",
    Tokens ? t("exercises.solve.tokens", { n: number(Tokens) }) : "",
    Cost && Cost > 0 ? t("exercises.solve.cost", { cost: number(Cost, Cost < 1 ? 4 : 2) }) : "",
  ].filter(Boolean).join(" · ")
}

function reasonOf(t: T, task: SolveTask): string {
  const key = task.Outcome === "locked" ? "locked" : task.Reason
  return key && hasMessage(`exercises.solve.reason.${key}`) ? t(`exercises.solve.reason.${key}`) : ""
}

function Mark({ task }: { task: SolveTask }) {
  if (task.State === "running") return <Spinner size="sm" />
  const Icon = task.Outcome === "solved" ? Check : task.Outcome === "unsolved" ? X : Minus
  return <Icon aria-hidden="true" className={cn("h-4 w-4", task.Outcome === "solved" ? "text-[var(--ib-ok)]" : task.Outcome === "unsolved" ? "text-destructive" : "text-muted-foreground")} />
}

function TaskRow({ task }: { task: SolveTask }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const steps = task.Steps ?? []
  const reason = reasonOf(t, task)
  const facts = spent(t, task)
  const outcome = task.State === "running" ? t("exercises.solve.outcome.running") : task.State === "pending" ? t("exercises.solve.outcome.pending") : t(`exercises.solve.outcome.${task.Outcome ?? "unchecked"}`)
  return <li className="solve-task">
    <span className="solve-mark"><Mark task={task} /></span>
    <span className="min-w-0 break-words text-foreground">{task.Name}</span>
    {reason
      ? <HoverTooltip text={reason} tap describe><span tabIndex={0} className="solve-outcome solve-outcome--why">{outcome}</span></HoverTooltip>
      : <span className="solve-outcome">{outcome}</span>}
    {(facts || steps.length > 0) && <span className="solve-facts">
      {facts && <span>{facts}</span>}
      {steps.length > 0 && <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="solve-steps-toggle">
        {t("exercises.solve.steps", { n: steps.length })}<ChevronDown aria-hidden="true" className={cn("h-3.5 w-3.5 transition-transform", open && "rotate-180")} />
      </button>}
    </span>}
    {open && <ol className="solve-steps" aria-label={t("exercises.solve.stepsOf", { name: task.Name })} tabIndex={0}>
      {steps.map((step) => <li key={step.Number}>
        <span className="text-right tabular-nums text-muted-foreground">{step.Number}</span>
        <span className="min-w-0"><span className="block break-words text-foreground">{step.Label}</span>{step.Preview && <span className="block whitespace-pre-wrap break-words text-muted-foreground">{step.Preview}</span>}</span>
      </li>)}
    </ol>}
  </li>
}

function summary(t: T, check: SolveCheck): string {
  const total = check.Tasks.length
  if (check.State === "starting") return t("exercises.solve.standStarting")
  if (check.State === "closing") return t(check.FailureReason ? "exercises.solve.ending" : "exercises.solve.stopping")
  if (check.State === "running") return t("exercises.solve.running", { n: Math.min(total, check.Tasks.filter((task) => task.State === "done").length + 1), total })
  if (check.State === "failed") return t("exercises.solve.failed", { reason: t(`exercises.solve.failure.${hasMessage(`exercises.solve.failure.${check.FailureReason}`) ? check.FailureReason : "other"}`) })
  return t("exercises.solve.solved", { n: check.Tasks.filter((task) => task.Outcome === "solved").length, total })
}

/** «Перевірка розвʼязанням»: how the last check goes or went, on «General» of a module and beside its chat. */
export function SolveCheckCard({ read, className }: { read: SolveCheckRead; className?: string }) {
  const t = useT()
  const [stopping, setStopping] = useState(false)
  const check = read.view?.Check
  if (!check && !read.failed) return null
  async function stop() {
    setStopping(true)
    try {
      await read.stop()
      toast.success(t("exercises.solve.stopped"))
    } catch (cause) {
      toastApiError(cause)
    } finally {
      setStopping(false)
    }
  }
  const active = solveActive(check)
  const total = check && !active ? spent(t, check) : ""
  return <section className={cn("general-section solve-check", className)} aria-labelledby="solve-check-title">
    <h2 id="solve-check-title" className="general-section-title">{t("exercises.solve.title")}</h2>
    {!check ? <LoadError compact message={t("exercises.solve.loadError")} error={read.failed} onRetry={read.retry} /> : <>
      <p role="status" className="flex items-center gap-2 text-sm text-foreground">{active && <Spinner size="sm" />}<span>{summary(t, check)}</span></p>
      {!active && read.view?.Changed && <p className="text-xs text-[var(--ib-warn)]">{t("exercises.solve.changed")}</p>}
      {/* A stand that is still coming up has nothing to say about the tasks. */}
      {check.State !== "starting" && <ul className="solve-tasks">{check.Tasks.map((task) => <TaskRow key={task.TaskID} task={task} />)}</ul>}
      {total && <p className="text-xs text-muted-foreground">{t("exercises.solve.total", { spent: total })}</p>}
      {(check.State === "starting" || check.State === "running") && <Button type="button" variant="outline" className="self-start" busy={stopping} busyLabel={t("exercises.solve.stopping")} onClick={() => void stop()}>{t("exercises.solve.stop")}</Button>}
    </>}
  </section>
}
