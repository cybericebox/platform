import { failureText } from "./failure"
import type { AssistantEvent, Attachment, Measure, RunVerdict, SessionStatus, StepKey, StepStatus, TaskSpec } from "@/api/assistant/types"

export interface ChatMessage {
  id: string
  role: "user" | "assistant"
  text: string
  /** A line the service always says in the same words: the page says it in its own language. */
  code?: string
  /** The assistant is still writing this message. */
  writing: boolean
}

export interface StepState {
  key: StepKey
  status: StepStatus
  startedAt: number | null
  endedAt: number | null
  error: string | null
  /** Which try of how many this is, when the service says it; the first one is not worth a word. */
  attempt: { n: number; of: number; reason: string | null } | null
}

/** One call of a tool within a stage. */
export interface StageAction {
  n: number
  run: number | null
  tool: string
  summary: string
  status: "running" | "done" | "failed"
  startedAt: number
  endedAt: number | null
}

export interface TestAction {
  n: number
  summary: string
  deadEnd: boolean
  thought: string | null
}

export interface TestRun {
  run: number
  total: number
  verdict: RunVerdict | null
  actions: TestAction[]
  /** How many actions it took, when the service gives only the number. */
  count: number
}

export interface SessionState {
  /** The last event applied; a new subscription asks for what comes after it. */
  seq: number
  status: SessionStatus
  expiresAt: string | null
  messages: ChatMessage[]
  spec: TaskSpec | null
  steps: StepState[]
  logs: Partial<Record<StepKey, string[]>>
  /** What was done within each stage, in order. */
  acts: Partial<Record<StepKey, StageAction[]>>
  runs: TestRun[]
  measure: Measure | null
  archive: { name: string; size: number } | null
  attachments: Attachment[]
  /** The catalog id of the task once it has been saved there. */
  savedExerciseId: string | null
  /** The last save that failed: its event, and the platform's error code. */
  saveFailure: { seq: number; code: string } | null
  /** The chat proposes to check the module by solving these tasks (none named: all). */
  checkAsked: { tasks: string[] } | null
  /** What went wrong last, in the words of the service; a new message or a new attempt clears it. */
  error: string | null
}

/** A log keeps its tail: a long build must not grow the page without bound. */
export const LOG_LIMIT = 2000

export const EMPTY_SESSION: SessionState = {
  seq: 0, status: "talking", expiresAt: null, messages: [], spec: null, steps: [], logs: {}, acts: {}, runs: [],
  measure: null, archive: null, attachments: [], savedExerciseId: null, saveFailure: null, checkAsked: null, error: null,
}

function upsertRun(runs: TestRun[], run: number, total: number, change: (current: TestRun) => TestRun): TestRun[] {
  const found = runs.some((item) => item.run === run)
  const list = found ? runs : [...runs, { run, total, verdict: null, actions: [], count: 0 }]
  return list.map((item) => item.run === run ? change({ ...item, total: total || item.total }) : item)
}

/** Applies one event. Events at or below the current sequence number are repeats and change nothing. */
export function applyEvent(state: SessionState, event: AssistantEvent): SessionState {
  if (event.seq <= state.seq) return state
  const next = { ...state, seq: event.seq }
  switch (event.type) {
    case "status":
      return { ...next, error: event.status === "working" ? null : next.error, saveFailure: event.status === "working" ? null : next.saveFailure, status: event.status, expiresAt: event.expiresAt ?? next.expiresAt }
    case "message":
      return { ...next, error: event.role === "user" ? null : next.error, messages: [...next.messages.filter((item) => item.id !== event.id), { id: event.id, role: event.role, text: event.text, code: event.code, writing: false }] }
    case "delta": {
      const known = next.messages.some((item) => item.id === event.id)
      const messages = known
        ? next.messages.map((item) => item.id === event.id ? { ...item, text: item.text + event.text, writing: true } : item)
        : [...next.messages, { id: event.id, role: "assistant" as const, text: event.text, writing: true }]
      return { ...next, messages }
    }
    case "message_end":
      return { ...next, messages: next.messages.map((item) => item.id === event.id ? { ...item, writing: false } : item) }
    case "spec":
      return { ...next, spec: event.spec }
    case "plan":
      // A new plan is a new attempt: what the previous one produced no longer describes the task.
      return {
        ...next, logs: {}, acts: {}, runs: [], measure: null, archive: null, savedExerciseId: null, saveFailure: null, checkAsked: null,
        steps: event.steps.map((key) => ({ key, status: "pending" as const, startedAt: null, endedAt: null, error: null, attempt: null })),
      }
    case "step": {
      const place = next.steps.findIndex((step) => step.key === event.key)
      if (place < 0) return next
      const waiting = event.status === "pending" || event.status === "queued"
      // A stage that starts again makes what the stages after it produced out of date.
      const restarts = (event.status === "running" || event.status === "queued") && next.steps[place].endedAt !== null
      const solve = next.steps.findIndex((step) => step.key === "solve")
      // The actions of the stage and of those after it belong to the attempt before.
      const later = new Set(next.steps.slice(place).map((step) => step.key))
      const acts = restarts ? { acts: Object.fromEntries(Object.entries(next.acts).filter(([key]) => !later.has(key))) } : {}
      const measured = restarts && solve >= place ? { runs: [], measure: null } : {}
      return {
        ...next, ...measured, ...acts,
        steps: next.steps.map((step, index) => {
          if (restarts && index > place) return { ...step, status: "pending" as const, startedAt: null, endedAt: null, error: null, attempt: null }
          if (index !== place) return step
          return {
            ...step, status: event.status, error: event.error ?? null,
            startedAt: event.status === "running" ? event.at : waiting ? null : step.startedAt,
            endedAt: event.status === "running" || waiting ? null : event.at,
            attempt: event.attempt && event.attempts && event.attempt > 1 ? { n: event.attempt, of: event.attempts, reason: event.reason ?? null } : event.attempt === 1 ? null : step.attempt,
          }
        }),
      }
    }
    case "log": {
      const lines = [...(next.logs[event.key] ?? []), event.line]
      return { ...next, logs: { ...next.logs, [event.key]: lines.length > LOG_LIMIT ? lines.slice(lines.length - LOG_LIMIT) : lines } }
    }
    case "run":
      return { ...next, runs: upsertRun(next.runs, event.run, event.total, (run) => ({ ...run, verdict: event.verdict ?? run.verdict, count: event.actions ?? run.count })) }
    case "act": {
      const list = next.acts[event.key] ?? []
      const same = (item: StageAction) => item.n === event.n && item.run === (event.run ?? null)
      const known = list.find(same)
      const item: StageAction = {
        n: event.n, run: event.run ?? null, tool: event.tool || known?.tool || "", summary: event.summary || known?.summary || "", status: event.status,
        startedAt: known?.startedAt ?? event.at, endedAt: event.status === "running" ? null : event.at,
      }
      const changed = known ? list.map((old) => same(old) ? item : old) : [...list, item]
      return { ...next, acts: { ...next.acts, [event.key]: changed.slice(-LOG_LIMIT) } }
    }
    case "action":
      return {
        ...next,
        runs: upsertRun(next.runs, event.run, 0, (run) => ({
          ...run, actions: [...run.actions.filter((item) => item.n !== event.n), { n: event.n, summary: event.summary, deadEnd: event.deadEnd, thought: event.thought ?? null }],
        })),
      }
    case "measure":
      return { ...next, measure: event.measure }
    case "archive":
      return { ...next, archive: { name: event.name, size: event.size } }
    case "attachments":
      return { ...next, attachments: event.files }
    case "saved":
      return { ...next, savedExerciseId: event.exerciseId, saveFailure: null }
    case "save_failed":
      return { ...next, saveFailure: { seq: event.seq, code: event.code } }
    case "check_asked":
      return { ...next, checkAsked: { tasks: event.tasks } }
    case "check":
      return { ...next, checkAsked: null }
    case "error":
      return { ...next, error: failureText(event.message, event.code) }
  }
}

/** The assistant is writing a reply, or the page is waiting for one after the author's message. */
export function assistantBusy(state: SessionState): boolean {
  const last = state.messages[state.messages.length - 1]
  return state.status === "talking" && last !== undefined && (last.role === "user" || last.writing)
}

/** The sources of an existing module never opened: there is no conversation to go on with. */
export function neverOpened(state: SessionState): boolean {
  return state.status === "failed" && state.messages.length === 0 && state.steps.length === 0
}

export function canSend(state: SessionState): boolean {
  return (state.status === "talking" || state.status === "ready" || state.status === "done" || state.status === "failed" || state.status === "stopped") && !assistantBusy(state)
}

export function stepDuration(step: StepState, now: number): number | null {
  if (step.startedAt === null) return null
  return Math.max(0, (step.endedAt ?? now) - step.startedAt)
}
