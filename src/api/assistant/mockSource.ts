// A stand-in for the assistant service: it plays a typical session of each kind of task in the browser (a short
// conversation, the stages of the work, test runs and a result), for looking at the screen without the service. Its texts are sample data and live in demo.json.
import demo from "./demo.json"
import type { AssistantEvent, AssistantEventBody, AssistantSource, Attachment, Idea, Measure, RunVerdict, StepKey, TaskSpec } from "./types"

/**
 * static: no infrastructure. auto: machines that set themselves up when they start. live: machines that also need work on the
 * running system, whose state is then saved. fail: the state could not be saved. trivial: the task is solved at once.
 */
export type DemoScenario = "static" | "auto" | "live" | "fail" | "trivial"

const AUTO: StepKey[] = ["author", "build", "exploit", "solve", "archive"]
const LIVE: StepKey[] = ["author", "provision", "configure", "snapshot", "exploit", "solve", "archive"]
const PLANS: Record<DemoScenario, StepKey[]> = { static: ["author", "solve", "archive"], auto: AUTO, live: LIVE, fail: LIVE, trivial: AUTO }

interface Session {
  events: AssistantEvent[]
  listeners: Set<(event: AssistantEvent) => void>
  timers: Set<number>
  replies: number
  working: boolean
  files: Attachment[]
}

export function createMockSource(scenario: DemoScenario = "auto", speed = 1): AssistantSource {
  const sessions = new Map<string, Session>()
  let counter = 0

  const session = (id: string): Session => {
    let found = sessions.get(id)
    if (!found) {
      // An id the mock has not seen is a session from before a reload: it starts empty.
      found = { events: [], listeners: new Set(), timers: new Set(), replies: 0, working: false, files: [] }
      sessions.set(id, found)
      emit(found, { type: "status", status: "talking", expiresAt: new Date(Date.now() + 2 * 3600_000).toISOString() })
    }
    return found
  }

  function emit(target: Session, body: AssistantEventBody) {
    const event = { ...body, seq: target.events.length + 1 } as AssistantEvent
    target.events.push(event)
    target.listeners.forEach((listener) => listener(event))
  }

  /** Runs the steps one after another, each after its delay; stop() cancels what has not run yet. */
  function play(target: Session, script: [number, () => void][]) {
    let at = 0
    for (const [delay, action] of script) {
      at += delay / speed
      const timer = window.setTimeout(() => { target.timers.delete(timer); action() }, at)
      target.timers.add(timer)
    }
  }

  function reply(target: Session) {
    const index = Math.min(target.replies, demo.replies.length - 1)
    target.replies += 1
    const id = `a${target.events.length}`
    const words = demo.replies[index].split(/(?<=\s)/)
    const script: [number, () => void][] = words.map((word) => [45, () => emit(target, { type: "delta", id, text: word })])
    script[0][0] = 900
    script.push([60, () => emit(target, { type: "message_end", id })])
    if (index === demo.replies.length - 1) {
      script.push([200, () => emit(target, { type: "spec", spec: { ...demo.spec, kind: scenario === "static" ? "static" : "dynamic" } as TaskSpec })])
      script.push([0, () => emit(target, { type: "status", status: "ready" })])
    }
    play(target, script)
  }

  function work(target: Session) {
    target.working = true
    const script: [number, () => void][] = []
    const step = (key: StepKey, lines: string[], lineDelay: number, failure?: string) => {
      script.push([300, () => emit(target, { type: "step", key, status: "running", at: Date.now() })])
      lines.forEach((line) => script.push([lineDelay, () => emit(target, { type: "log", key, line })]))
      script.push([500, () => emit(target, { type: "step", key, status: failure ? "failed" : "done", at: Date.now(), error: failure })])
    }
    script.push([0, () => emit(target, { type: "status", status: "working" })])
    const plan = PLANS[scenario]
    script.push([0, () => emit(target, { type: "plan", steps: plan })])
    for (const key of plan.slice(0, plan.indexOf("solve"))) {
      if (scenario === "fail" && key === "snapshot") {
        step(key, demo.failLog, 500, demo.failError)
        script.push([0, () => { target.working = false; emit(target, { type: "status", status: "failed" }) }])
        play(target, script)
        return
      }
      step(key, demo.logs[key as keyof typeof demo.logs], key === "configure" ? 900 : 500)
    }

    const runs = scenario === "trivial" ? [demo.runs[2].slice(0, 3), demo.runs[2].slice(0, 2), demo.runs[2].slice(0, 3)] : demo.runs
    const verdicts = (scenario === "trivial" ? ["solved", "solved", "solved"] : demo.verdicts) as RunVerdict[]
    script.push([300, () => emit(target, { type: "step", key: "solve", status: "running", at: Date.now() })])
    runs.forEach((actions, index) => {
      const run = index + 1
      script.push([400, () => emit(target, { type: "run", run, total: runs.length })])
      actions.forEach((action, n) => script.push([700, () => emit(target, { type: "action", run, n: n + 1, ...action })]))
      script.push([300, () => emit(target, { type: "run", run, total: runs.length, verdict: verdicts[index], actions: actions.length })])
    })

    const solved = verdicts.filter((verdict) => verdict === "solved").length
    const measure: Measure = scenario === "trivial"
      ? { runs: runs.length, solved, actionsMedian: 3, band: "elementary", calibrated: false, trivial: true }
      : { runs: runs.length, solved, actionsMedian: 7, band: "medium", calibrated: false, trivial: false, solverVersion: "demo-1" }
    script.push([900, () => emit(target, { type: "measure", measure })])
    script.push([0, () => emit(target, { type: "step", key: "solve", status: "done", at: Date.now() })])
    step("archive", demo.logs.archive, 250)
    script.push([0, () => emit(target, { type: "archive", name: "sluzhbovi-notatky.zip", size: 151_300_000 })])
    script.push([0, () => { target.working = false; emit(target, { type: "status", status: "done" }) }])
    play(target, script)
  }

  return {
    async ideas() { return demo.ideas as Idea[] },
    async open(seed) {
      counter += 1
      const id = `demo-${Date.now().toString(36)}-${counter}`
      const target = session(id)
      // A session seeded from a task already has its description.
      if (seed) {
        emit(target, { type: "spec", spec: { ...demo.spec, kind: scenario === "static" ? "static" : "dynamic" } as TaskSpec })
        emit(target, { type: "status", status: "ready" })
      }
      return id
    },
    async attach(sessionId, file) {
      const target = session(sessionId)
      target.files = [...target.files, { id: `f${target.events.length}`, name: file.name, size: file.size }]
      emit(target, { type: "attachments", files: target.files })
    },
    async detach(sessionId, attachmentId) {
      const target = session(sessionId)
      target.files = target.files.filter((file) => file.id !== attachmentId)
      emit(target, { type: "attachments", files: target.files })
    },
    async saveRunning() {
      // The scripted save ends within its own call.
      return false
    },
    async save(sessionId) {
      const target = session(sessionId)
      await new Promise((resolve) => window.setTimeout(resolve, 900 / speed))
      emit(target, { type: "saved", exerciseId: "00000000-0000-4000-8000-000000000001" })
    },
    async send(sessionId, text) {
      const target = session(sessionId)
      emit(target, { type: "message", id: `u${target.events.length}`, role: "user", text })
      // After the work has ended a message reopens the conversation about the same task.
      emit(target, { type: "status", status: "talking" })
      reply(target)
    },
    async start(sessionId) { work(session(sessionId)) },
    async stop(sessionId) {
      const target = session(sessionId)
      target.timers.forEach((timer) => window.clearTimeout(timer))
      target.timers.clear()
      if (target.working) {
        target.working = false
        emit(target, { type: "status", status: "stopped" })
        return
      }
      // A reply cut short still ends, so the message does not stay "being written" for ever.
      const open = [...target.events].reverse().find((event) => event.type === "delta")
      if (open && open.type === "delta") emit(target, { type: "message_end", id: open.id })
    },
    subscribe(sessionId, afterSeq, onEvent) {
      const target = session(sessionId)
      target.events.filter((event) => event.seq > afterSeq).forEach(onEvent)
      target.listeners.add(onEvent)
      return () => { target.listeners.delete(onEvent) }
    },
    async download() {
      return { blob: new Blob([JSON.stringify(demo.spec, null, 2)], { type: "application/json" }), filename: "sluzhbovi-notatky.json" }
    },
    async close(sessionId) {
      const target = session(sessionId)
      target.timers.forEach((timer) => window.clearTimeout(timer))
      target.timers.clear()
      emit(target, { type: "status", status: "closed" })
    },
  }
}
