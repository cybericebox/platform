// Translates what the service sends into the page's events. The service names its fields in
// snake_case and reports more run verdicts than the page distinguishes; both differences end here.
import type { SseFrame } from "./sse"
import type { AssistantEvent, AssistantEventBody, Attachment, Measure, RunVerdict, SessionStatus, SpecNeed, SpecTask, StepStatus, TaskSpec } from "./types"

type Wire = Record<string, unknown>

const STATUSES: SessionStatus[] = ["loading", "talking", "ready", "working", "done", "failed", "stopped", "closed"]
const STEP_STATUSES: StepStatus[] = ["pending", "queued", "running", "done", "failed", "skipped"]

const VERDICTS: Record<string, RunVerdict> = {
  solved: "solved", gave_up: "gave_up", wrong_answers: "wrong_answers", stalled: "stalled", refused: "refused", done: "done", stopped: "stopped",
  budget_actions: "out_of_budget", budget_tokens: "out_of_budget", budget_time: "out_of_budget",
  // The model endpoint failed: the run says nothing about the task and is not an outcome.
  inference_error: "excluded",
}

const text = (value: unknown): string => typeof value === "string" ? value : ""
const count = (value: unknown): number => typeof value === "number" && Number.isFinite(value) ? value : 0
const list = (value: unknown): unknown[] => Array.isArray(value) ? value : []

/** The tasks of a module; one without a name is left out, a single exercise has none. */
function specTasks(value: unknown): SpecTask[] | undefined {
  const tasks = list(value).flatMap((item) => {
    const w = (item && typeof item === "object" ? item : {}) as Wire
    return text(w.name) ? [{ kind: w.kind === "theory" ? "theory" as const : "practice" as const, name: text(w.name), answer: text(w.answer), difficulty: text(w.difficulty), needs: list(w.needs).filter((need): need is SpecNeed => need === "machine" || need === "files") }] : []
  })
  return tasks.length > 0 ? tasks : undefined
}

function body(type: string, w: Wire): AssistantEventBody | null {
  switch (type) {
    case "status": {
      const status = text(w.status) as SessionStatus
      if (!STATUSES.includes(status)) return null
      return { type, status, expiresAt: text(w.expires_at) || undefined }
    }
    case "message": {
      const role = text(w.role)
      if (role !== "user" && role !== "assistant") return null
      return { type, id: text(w.id), role, text: text(w.text), code: text(w.code) || undefined }
    }
    case "delta":
      return { type, id: text(w.id), text: text(w.text) }
    case "message_end":
      return { type, id: text(w.id) }
    case "spec": {
      const spec: TaskSpec = { name: text(w.name), story: text(w.story), kind: text(w.kind), category: text(w.category), difficulty: text(w.difficulty), tags: list(w.tags).map(text).filter(Boolean), tasks: specTasks(w.tasks) }
      return { type, spec }
    }
    case "plan":
      return { type, steps: list(w.steps).map(text).filter(Boolean) }
    case "step": {
      // The service says "error" for a stage that failed.
      const status = (text(w.status) === "error" ? "failed" : text(w.status)) as StepStatus
      if (!STEP_STATUSES.includes(status)) return null
      return { type, key: text(w.key), status, at: count(w.at), error: text(w.error) || undefined, attempt: count(w.attempt) || undefined, attempts: count(w.attempts) || undefined, reason: text(w.reason) || undefined }
    }
    case "log":
      return { type, key: text(w.key), line: text(w.line) }
    case "run":
      return { type, run: count(w.run), total: count(w.total), verdict: VERDICTS[text(w.verdict)], actions: typeof w.actions === "number" ? w.actions : undefined }
    case "action": {
      // With a stage key it is a call of a tool as it happens; without one, a step of a test run.
      const status = text(w.status)
      if (text(w.key) !== "") {
        if (status !== "running" && status !== "done" && status !== "failed") return null
        return { type: "act", key: text(w.key), n: count(w.n), tool: text(w.tool), summary: text(w.summary), status, at: count(w.at), run: count(w.run) || undefined }
      }
      return { type, run: count(w.run), n: count(w.n), summary: text(w.summary), deadEnd: w.dead_end === true, thought: text(w.thought) || undefined }
    }
    case "measure": {
      const measure: Measure = {
        runs: count(w.runs), solved: count(w.solved), actionsMedian: typeof w.actions_median === "number" ? w.actions_median : null,
        band: text(w.band), calibrated: w.calibrated === true, trivial: w.ai_trivial === true, solverVersion: text(w.solver_version) || undefined,
        excluded: count(w.excluded) || undefined,
      }
      return { type, measure }
    }
    case "archive":
      return { type, name: text(w.name), size: count(w.size) }
    case "attachments": {
      const files: Attachment[] = list(w.files).map((file) => {
        const item = (file ?? {}) as Wire
        return { id: text(item.id), name: text(item.name), size: count(item.size) }
      }).filter((file) => file.id !== "")
      return { type, files }
    }
    case "saved":
      return text(w.exercise_id) ? { type, exerciseId: text(w.exercise_id) } : null
    case "save_failed":
      return { type, code: text(w.code) }
    case "check_asked":
      return { type, tasks: list(w.tasks).map(text).filter(Boolean) }
    case "check":
      return { type }
    case "error":
      return { type, message: text(w.message), code: text(w.code) || undefined }
    default:
      return null
  }
}

/**
 * The page's event for a frame, or null for one it has no use for: a type it does not know (the
 * service may be newer than the page), a frame without a sequence number, or a malformed one.
 */
export function fromWire(frame: SseFrame): AssistantEvent | null {
  const seq = Number(frame.id)
  if (frame.id === null || frame.id === "" || !Number.isInteger(seq) || seq <= 0) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(frame.data)
  } catch {
    return null
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null
  const event = body(frame.event, parsed as Wire)
  return event ? { ...event, seq } as AssistantEvent : null
}
