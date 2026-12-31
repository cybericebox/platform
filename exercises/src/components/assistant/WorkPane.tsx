"use client"

import { useEffect, useRef, useState, type ReactNode } from "react"
import { BrainCircuit, Check, ChevronDown, Minus, TriangleAlert, X, Download } from "lucide-react"
import Link from "next/link"
import type { Measure, SpecTask } from "@/api/assistant/types"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { useT } from "@/i18n/useT"
import { hasMessage } from "@/i18n/hasMessage"
import { categoryName, levelName } from "@/lib/assistant/category"
import { FailureNote } from "./FailureNote"
import { SaveFailureNote, type SaveProblem } from "./FailureNote"
import { stepDuration, type SessionState, type StageAction, type StepState, type TestRun } from "@/lib/assistant/session"
import { KIND_ICON } from "@/components/exercises/editor/tasks/TaskRail"
import { exerciseHref } from "@/lib/exerciseRoutes"
import { cn } from "@/utils/cn"

function clock(ms: number): string {
  const seconds = Math.round(ms / 1000)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`
}

/** A size in words: kilobytes below a megabyte, so a small archive is not "0.0". */
function size(bytes: number, t: ReturnType<typeof useT>): string {
  return bytes < 1_000_000 ? t("exercises.assistant.size.kb", { kb: Math.max(1, Math.round(bytes / 1000)) }) : t("exercises.assistant.size", { mb: (bytes / 1_000_000).toFixed(bytes < 10_000_000 ? 1 : 0) })
}

function Chip({ children }: { children: string }) {
  return <span className="rounded-md border border-border px-1.5 py-0.5 text-xs text-muted-foreground">{children}</span>
}

/** The tasks a module will have, so the author sees them before the work starts. */
function TaskList({ tasks }: { tasks: SpecTask[] }) {
  const t = useT()
  return <ol aria-label={t("exercises.assistant.tasks")} className="flex flex-col border-t border-border pt-1">
    {tasks.map((task, index) => {
      const choice = task.kind === "theory" ? "theory" : hasMessage(`ed.b.kind.${task.answer}`) ? task.answer : "practice"
      const Icon = KIND_ICON[choice as keyof typeof KIND_ICON] ?? KIND_ICON.flag
      return <li key={index} className="grid grid-cols-[1.25rem_minmax(0,1fr)] gap-x-2 py-1.5 text-sm">
        <span className="text-right font-mono text-xs leading-5 text-muted-foreground">{index + 1}</span>
        <span className="min-w-0">
          <span className="block break-words text-foreground">{task.name}</span>
          <span className="flex items-center gap-1 text-xs text-muted-foreground">
            <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />{[t(`ed.b.kind.${choice}`), task.difficulty && levelName(task.difficulty)].filter(Boolean).join(" · ")}
          </span>
          {task.needs.map((need) => <span key={need} className="flex items-center gap-1 text-xs text-[var(--ib-warn)]">
            <TriangleAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />{t(`exercises.assistant.needs.${need}`)}
          </span>)}
        </span>
      </li>
    })}
  </ol>
}

function SpecCard({ state }: { state: SessionState }) {
  const t = useT()
  const spec = state.spec
  if (!spec) return null
  return <section aria-label={t("exercises.assistant.spec")} className="flex flex-col gap-2 rounded-lg border border-border bg-card p-3">
    <h2 className="text-sm font-semibold text-foreground">{spec.name}</h2>
    <p className="text-sm text-muted-foreground">{spec.story}</p>
    <div className="flex flex-wrap gap-1.5">
      {spec.category && <Chip>{categoryName(spec.category)}</Chip>}
      {hasMessage(`exercises.assistant.kind.${spec.kind}`) && <Chip>{t(`exercises.assistant.kind.${spec.kind}`)}</Chip>}
      {spec.difficulty && <Chip>{t("exercises.assistant.declared", { level: levelName(spec.difficulty) })}</Chip>}
      {spec.tags.filter((tag) => tag.toLowerCase() !== categoryName(spec.category).toLowerCase()).map((tag) => <Chip key={tag}>{tag}</Chip>)}
    </div>
    {spec.tasks && <TaskList tasks={spec.tasks} />}
    {spec.tasks?.some((task) => task.needs.length > 0) && <p role="status" className="rounded-md bg-[var(--ib-warn-bg)] px-2.5 py-2 text-xs text-[var(--ib-warn)]">{t("exercises.assistant.needs")}</p>}
  </section>
}

/** The lines of one stage. It follows the tail while the reader is at the bottom. */
function LogView({ lines, label }: { lines: string[]; label: string }) {
  const box = useRef<HTMLPreElement>(null)
  const pinned = useRef(true)
  useEffect(() => {
    const node = box.current
    if (node && pinned.current) node.scrollTop = node.scrollHeight
  }, [lines])
  return <pre ref={box} tabIndex={0} aria-label={label}
    onScroll={(event) => { const node = event.currentTarget; pinned.current = node.scrollHeight - node.scrollTop - node.clientHeight < 24 }}
    className="max-h-48 overflow-auto rounded-md border border-border bg-muted/40 p-2 font-mono text-xs leading-5 text-[var(--ib-body)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{lines.join("\n")}</pre>
}

function RunList({ runs }: { runs: TestRun[] }) {
  const t = useT()
  return <ol className="flex flex-col gap-3">
    {runs.map((run) => <li key={run.run} className="flex flex-col gap-1">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="font-medium text-foreground">{t("exercises.assistant.run", { n: run.run, total: run.total })}</span>
        {run.verdict
          ? <span className={run.verdict === "solved" ? "text-[var(--ib-ok)]" : "text-muted-foreground"}>{t(`exercises.assistant.verdict.${run.verdict}`, { n: Math.max(run.actions.length, run.count) })}</span>
          : <Spinner size="sm" label={t("exercises.assistant.running")} />}
      </div>
      <ol className="flex flex-col">
        {run.actions.map((action) => <li key={action.n} className="grid grid-cols-[1.5rem_minmax(0,1fr)] gap-x-1 py-0.5 text-xs leading-5">
          <span className="text-right tabular-nums text-muted-foreground">{action.n}</span>
          <span className="min-w-0">
            <span className={cn("block truncate font-mono", action.deadEnd ? "text-muted-foreground" : "text-foreground")} data-overflow-tip={action.summary}>{action.summary}</span>
            {action.thought && <span className="block text-muted-foreground">{action.thought}</span>}
          </span>
        </li>)}
      </ol>
    </li>)}
  </ol>
}

/** The calls of tools within a stage, as they happen. */
function ActList({ acts, now }: { acts: StageAction[]; now: number }) {
  const t = useT()
  return <ol className="flex flex-col">
    {acts.map((act) => <li key={`${act.run ?? 0}-${act.n}`} className="grid grid-cols-[1.25rem_minmax(0,1fr)_auto] items-start gap-x-1.5 py-0.5 text-xs leading-5">
      <span className="flex h-5 items-center">{act.status === "running" ? <Spinner size="sm" label={t("exercises.assistant.running")} />
        : act.status === "failed" ? <X className="h-3.5 w-3.5 text-destructive" aria-label={t("exercises.assistant.stepStatus.failed")} />
        : <Check className="h-3.5 w-3.5 text-[var(--ib-ok)]" aria-hidden="true" />}</span>
      <span className="min-w-0 break-words text-foreground">{act.summary || act.tool}</span>
      <span className="tabular-nums text-muted-foreground">{clock(Math.max(0, (act.endedAt ?? now) - act.startedAt))}</span>
    </li>)}
  </ol>
}

function MeasureView({ measure }: { measure: Measure }) {
  const t = useT()
  const rows: [string, string][] = [
    [t("exercises.assistant.measure.solved"), t("exercises.assistant.measure.solvedValue", { solved: measure.solved, runs: measure.runs })],
    [t("exercises.assistant.measure.actions"), measure.actionsMedian === null ? t("exercises.assistant.measure.none") : String(measure.actionsMedian)],
    ...(measure.band ? [[t("exercises.assistant.measure.band"), levelName(measure.band)] as [string, string]] : []),
    ...(measure.excluded ? [[t("exercises.assistant.measure.excluded"), String(measure.excluded)] as [string, string]] : []),
    ...(measure.solverVersion ? [[t("exercises.assistant.measure.version"), measure.solverVersion] as [string, string]] : []),
  ]
  return <div className="flex flex-col gap-2">
    <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 text-sm">
      {rows.map(([name, value]) => <div key={name} className="contents"><dt className="text-muted-foreground">{name}</dt><dd className="text-right font-medium text-foreground">{value}</dd></div>)}
    </dl>
    {!measure.calibrated && <p className="text-xs text-muted-foreground">{t("exercises.assistant.measure.provisional")}</p>}
    {measure.trivial && <p role="status" className="flex items-start gap-2 rounded-md bg-[var(--ib-warn-bg)] px-2.5 py-2 text-xs text-[var(--ib-warn)]">
      <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" /><span>{t("exercises.assistant.measure.trivial")}</span>
    </p>}
  </div>
}

function StepMark({ step, index }: { step: StepState; index: number }) {
  const t = useT()
  const box = "flex h-5 w-5 shrink-0 items-center justify-center"
  if (step.status === "running") return <span className={box}><Spinner size="sm" label={t("exercises.assistant.running")} /></span>
  if (step.status === "done") return <span className={cn(box, "text-[var(--ib-ok)]")}><Check className="h-4 w-4" aria-hidden="true" /></span>
  if (step.status === "failed") return <span className={cn(box, "text-destructive")}><X className="h-4 w-4" aria-hidden="true" /></span>
  if (step.status === "skipped") return <span className={cn(box, "text-muted-foreground")}><Minus className="h-4 w-4" aria-hidden="true" /></span>
  return <span className={cn(box, "text-xs tabular-nums text-muted-foreground")} aria-hidden="true">{index + 1}</span>
}

function StepRow({ step, index, state, now }: { step: StepState; index: number; state: SessionState; now: number }) {
  const t = useT()
  const lines = state.logs[step.key] ?? []
  const acts = state.acts[step.key] ?? []
  const detail: "runs" | "measure" | "acts" | "log" | null = step.key === "solve" && state.runs.length > 0 ? "runs"
    : step.key === "solve" && state.measure ? "measure"
    : acts.length > 0 ? "acts"
    : lines.length > 0 ? "log" : null
  // What the author came for is open without a click: the stage that is running, a failed one, and a doubt about the level.
  const measured = step.key === "solve" ? state.measure : null
  const auto = step.status === "running" || step.status === "failed" || Boolean(measured?.trivial)
  const [chosen, setChosen] = useState<boolean | null>(null)
  const open = detail !== null && (chosen ?? auto)
  const duration = stepDuration(step, now)
  // A stage the page has no name for yet is shown by its key rather than hidden.
  const label = hasMessage(`exercises.assistant.step.${step.key}`) ? t(`exercises.assistant.step.${step.key}`) : step.key
  const panel = `assistant-step-${step.key}`
  return <li className="border-b border-border last:border-b-0">
    <button type="button" disabled={detail === null} aria-expanded={detail === null ? undefined : open} aria-controls={detail === null ? undefined : panel}
      onClick={() => setChosen(!open)}
      className="flex min-h-8 w-full items-center gap-2 py-1.5 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11">
      <StepMark step={step} index={index} />
      <span className={cn("min-w-0 flex-1 truncate", step.status === "pending" || step.status === "queued" || step.status === "skipped" ? "text-muted-foreground" : "text-foreground")}>{label}</span>
      <span className="sr-only">{t(`exercises.assistant.stepStatus.${step.status}`)}</span>
      {step.status === "queued" && <span aria-hidden="true" className="shrink-0 text-xs text-muted-foreground">{t("exercises.assistant.stepStatus.queued")}</span>}
      {step.attempt && <span className="shrink-0 text-xs text-muted-foreground">{t("exercises.assistant.run", { n: step.attempt.n, total: step.attempt.of })}</span>}
      {duration !== null && <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{clock(duration)}</span>}
      <ChevronDown aria-hidden="true" className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180", detail === null && "invisible")} />
    </button>
    {step.attempt?.reason && step.status !== "done" && <p className="pb-2 pl-7 text-xs text-muted-foreground">{t("exercises.assistant.attempt.reason", { reason: step.attempt.reason })}</p>}
    {step.error && <div className="pb-2 pl-7"><FailureNote text={step.error} /></div>}
    {open && <div id={panel} className="pb-3 pl-7">
      {detail === "log" ? <LogView lines={lines} label={label} /> : <div className="flex flex-col gap-3">
        {acts.length > 0 && <ActList acts={acts} now={now} />}
        {detail === "acts" && lines.length > 0 && <LogView lines={lines} label={label} />}
        {measured && <MeasureView measure={measured} />}
        {state.runs.length > 0 && <RunList runs={state.runs} />}
      </div>}
    </div>}
  </li>
}

/** What the pane beside the conversation shows: the module (its description and the result) or how the work goes. */
export type WorkView = "module" | "steps"

export function WorkPane({ state, view, onStart, onStop, onDownload, onSave, starting, stopping, downloading, saving, saveProblem = null, solve, className }: {
  state: SessionState
  view: WorkView
  onStart: () => void
  onStop: () => void
  onDownload: () => void
  onSave: () => void
  starting: boolean
  stopping: boolean
  downloading: boolean
  saving: boolean
  saveProblem?: SaveProblem | null
  /** The check of the module by solving it: `start` when one can be started now, `card` how the last one went. */
  solve?: { start?: () => void; card: ReactNode }
  className?: string
}) {
  const t = useT()
  const working = state.status === "working"
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!working) return
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [working])

  // While the work runs the list follows what is new, as long as the reader has not scrolled away.
  const body = useRef<HTMLDivElement>(null)
  const pinned = useRef(true)
  useEffect(() => {
    const node = body.current
    if (node && working && pinned.current) node.scrollTop = node.scrollHeight
  }, [working, view, state.seq])
  // When the work ends well the result is at the top: bring it into view.
  const finished = state.status === "done"
  useEffect(() => {
    if (finished && body.current) body.current.scrollTop = 0
  }, [finished])

  const again = state.status === "failed" || state.status === "stopped" || state.status === "done"
  const canStart = state.status === "ready" || again
  // A module of the catalog is being changed: the actions speak of changes, not of a new module.
  const editing = state.messages.some((message) => message.code === "edit_loaded")
  // The stages scroll; the action that starts or stops the work stays in view under them.
  return <aside aria-label={t(view === "module" ? "exercises.assistant.work" : "exercises.assistant.steps")} className={cn("flex min-h-0 min-w-0 flex-col gap-3", className)}>
    <div ref={body} className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto"
      onScroll={(event) => { const node = event.currentTarget; pinned.current = node.scrollHeight - node.scrollTop - node.clientHeight < 48 }}>
    {view === "module" && <SpecCard state={state} />}
    {view === "module" && state.archive && <section aria-label={t("exercises.assistant.result")} className="flex flex-col gap-3 rounded-lg border border-border bg-card p-3">
      <div className="flex items-baseline justify-between gap-2">
        <span className="min-w-0 truncate font-mono text-sm text-foreground" data-overflow-tip={state.archive.name}>{state.archive.name}</span>
        <span className="shrink-0 text-xs text-muted-foreground">{size(state.archive.size, t)}</span>
      </div>
      {state.measure && <p className="text-sm text-foreground">{t(!state.measure.band ? "exercises.assistant.result.solved" : state.measure.calibrated ? "exercises.assistant.result.level" : "exercises.assistant.result.levelProvisional", { band: levelName(state.measure.band), solved: state.measure.solved, runs: state.measure.runs })}</p>}
      {state.savedExerciseId
        ? <p role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-[var(--ib-ok-bg)] px-2.5 py-2 text-sm text-[var(--ib-ok)]">
          <span>{t(editing ? "exercises.assistant.edit.saved" : "exercises.assistant.saved")}</span>
          <Link href={exerciseHref(state.savedExerciseId)} className="font-medium underline underline-offset-2">{t("exercises.assistant.saved.open")}</Link>
        </p>
        : <Button onClick={onSave} busy={saving} busyLabel={t(editing ? "exercises.assistant.edit.saving" : "exercises.assistant.saving")}>{t(editing ? "exercises.assistant.edit.save" : "exercises.assistant.save")}</Button>}
      {!state.savedExerciseId && saveProblem && <SaveFailureNote problem={saveProblem} />}
      {state.checkAsked && (solve?.start || !state.savedExerciseId) && <p role="status" className="text-sm text-foreground">{t(state.savedExerciseId ? "exercises.solve.asked" : "exercises.solve.askedUnsaved")}</p>}
      {solve?.start && <Button variant={state.checkAsked ? "default" : "outline"} onClick={solve.start}><BrainCircuit aria-hidden="true" className="h-4 w-4" />{t("exercises.solve.action")}</Button>}
      <Button variant="outline" onClick={onDownload} busy={downloading} busyLabel={t("exercises.assistant.downloading")}><Download aria-hidden="true" className="h-4 w-4" />{t("exercises.assistant.download")}</Button>
    </section>}
    {view === "module" && solve?.card}
    {view === "steps" && state.steps.length > 0 && <section aria-label={t("exercises.assistant.steps")} className="rounded-lg border border-border bg-card px-3">
      <p className="flex items-center justify-between gap-2 border-b border-border py-2 text-xs text-muted-foreground">
        <span>{t("exercises.assistant.progress", { done: state.steps.filter((step) => step.status === "done" || step.status === "skipped").length, total: state.steps.length })}</span>
        <span className="tabular-nums">{clock(state.steps.reduce((sum, step) => sum + (stepDuration(step, now) ?? 0), 0))}</span>
      </p>
      <ol>{state.steps.map((step, index) => <StepRow key={step.key} step={step} index={index} state={state} now={now} />)}</ol>
    </section>}
    {view === "steps" && state.status === "stopped" && <p role="status" className="text-sm text-muted-foreground">{t("exercises.assistant.stopped")}</p>}
    </div>
    {working
      ? <Button variant="outline" onClick={onStop} busy={stopping} busyLabel={t("exercises.assistant.stopping")}>{t("exercises.assistant.stop")}</Button>
      : canStart && <Button variant={state.status === "ready" ? "default" : "outline"} onClick={onStart} busy={starting} busyLabel={t("exercises.assistant.starting")}>
        {t(editing ? (again ? "exercises.assistant.edit.startAgain" : "exercises.assistant.edit.start") : again ? "exercises.assistant.startAgain" : "exercises.assistant.start")}
      </Button>}
  </aside>
}
