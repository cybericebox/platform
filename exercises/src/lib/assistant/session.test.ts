import { describe, expect, it } from "vitest"
import type { AssistantEvent, AssistantEventBody } from "@/api/assistant/types"
import { applyEvent, assistantBusy, canSend, EMPTY_SESSION, LOG_LIMIT, stepDuration, type SessionState } from "./session"

function play(bodies: AssistantEventBody[], from: SessionState = EMPTY_SESSION): SessionState {
  return bodies.reduce((state, body, index) => applyEvent(state, { ...body, seq: from.seq + index + 1 } as AssistantEvent), from)
}

describe("applyEvent", () => {
  it("assembles a reply from its pieces and marks it finished", () => {
    let state = play([
      { type: "message", id: "u1", role: "user", text: "hi" },
      { type: "delta", id: "a1", text: "Hel" },
      { type: "delta", id: "a1", text: "lo" },
    ])
    expect(state.messages.map((message) => [message.role, message.text, message.writing])).toEqual([["user", "hi", false], ["assistant", "Hello", true]])
    expect(assistantBusy(state)).toBe(true)
    expect(canSend(state)).toBe(false)
    state = play([{ type: "message_end", id: "a1" }], state)
    expect(state.messages[1].writing).toBe(false)
    expect(assistantBusy(state)).toBe(false)
    expect(canSend(state)).toBe(true)
  })

  it("waits for the reply as soon as the author's message is in", () => {
    const state = play([{ type: "message", id: "u1", role: "user", text: "hi" }])
    expect(assistantBusy(state)).toBe(true)
  })

  it("ignores an event it has already applied", () => {
    const state = play([{ type: "delta", id: "a1", text: "once" }])
    const again = applyEvent(state, { seq: 1, type: "delta", id: "a1", text: "once" })
    expect(again).toBe(state)
    expect(again.messages[0].text).toBe("once")
  })

  it("starts the later stages over when a stage runs again, and names the attempt", () => {
    const state = play([
      { type: "plan", steps: ["author", "build", "solve"] },
      { type: "step", key: "author", status: "running", at: 1 },
      { type: "step", key: "author", status: "done", at: 2 },
      { type: "step", key: "build", status: "queued", at: 2 },
      { type: "step", key: "build", status: "running", at: 3 },
      { type: "step", key: "build", status: "done", at: 4 },
      { type: "step", key: "solve", status: "running", at: 4 },
      { type: "run", run: 1, total: 2, verdict: "stalled", actions: 20 },
      { type: "step", key: "solve", status: "done", at: 5 },
      { type: "step", key: "author", status: "running", at: 6, attempt: 2, attempts: 3, reason: "the solver found no flag" },
    ])
    expect(state.steps.map((step) => [step.key, step.status, step.startedAt])).toEqual([["author", "running", 6], ["build", "pending", null], ["solve", "pending", null]])
    expect(state.steps[0].attempt).toEqual({ n: 2, of: 3, reason: "the solver found no flag" })
    expect(state.runs).toEqual([])
  })

  it("follows a call of a tool from its start to its end, and drops it when the stage starts again", () => {
    const begun = play([
      { type: "plan", steps: ["author", "build"] },
      { type: "step", key: "author", status: "running", at: 1 },
      { type: "act", key: "author", n: 1, tool: "write_file", summary: "Writing app.py", status: "running", at: 10 },
    ])
    expect(begun.acts.author).toEqual([{ n: 1, run: null, tool: "write_file", summary: "Writing app.py", status: "running", startedAt: 10, endedAt: null }])
    const ended = play([{ type: "act", key: "author", n: 1, tool: "write_file", summary: "", status: "done", at: 60 }, { type: "step", key: "author", status: "done", at: 70 }], begun)
    expect(ended.acts.author).toEqual([{ n: 1, run: null, tool: "write_file", summary: "Writing app.py", status: "done", startedAt: 10, endedAt: 60 }])
    expect(play([{ type: "step", key: "author", status: "running", at: 80, attempt: 2, attempts: 3 }], ended).acts.author).toBeUndefined()
  })

  it("takes no message while the sources of a module are on their way", () => {
    expect(canSend(play([{ type: "status", status: "loading" }]))).toBe(false)
  })

  it("tracks the stages, their times and their errors", () => {
    const state = play([
      { type: "plan", steps: ["app", "environment"] },
      { type: "step", key: "app", status: "running", at: 1000 },
      { type: "step", key: "app", status: "done", at: 4000 },
      { type: "step", key: "environment", status: "running", at: 4000 },
      { type: "step", key: "environment", status: "failed", at: 9000, error: "no image" },
    ])
    expect(state.steps.map((step) => [step.key, step.status, step.error])).toEqual([["app", "done", null], ["environment", "failed", "no image"]])
    expect(stepDuration(state.steps[0], 99_000)).toBe(3000)
    expect(stepDuration(state.steps[1], 99_000)).toBe(5000)
  })

  it("counts a running stage up to now and a waiting one not at all", () => {
    const state = play([{ type: "plan", steps: ["app", "archive"] }, { type: "step", key: "app", status: "running", at: 1000 }])
    expect(stepDuration(state.steps[0], 7000)).toBe(6000)
    expect(stepDuration(state.steps[1], 7000)).toBeNull()
  })

  it("starts a new attempt clean", () => {
    const first = play([
      { type: "plan", steps: ["app"] },
      { type: "log", key: "app", line: "old" },
      { type: "run", run: 1, total: 1 },
      { type: "measure", measure: { runs: 1, solved: 1, actionsMedian: 2, band: "easy", calibrated: false, trivial: false } },
      { type: "archive", name: "a.zip", size: 1 },
    ])
    const second = play([{ type: "plan", steps: ["app", "archive"] }], first)
    expect(second.logs).toEqual({})
    expect(second.runs).toEqual([])
    expect(second.measure).toBeNull()
    expect(second.archive).toBeNull()
    expect(second.steps.map((step) => step.status)).toEqual(["pending", "pending"])
  })

  it("keeps the tail of a long log", () => {
    const lines = Array.from({ length: LOG_LIMIT + 5 }, (_, index) => ({ type: "log" as const, key: "app" as const, line: String(index) }))
    const state = play(lines)
    expect(state.logs.app).toHaveLength(LOG_LIMIT)
    expect(state.logs.app?.[0]).toBe("5")
  })

  it("collects the actions of each test run and its verdict", () => {
    const state = play([
      { type: "run", run: 1, total: 2 },
      { type: "action", run: 1, n: 1, summary: "GET /", deadEnd: false, thought: "look" },
      { type: "action", run: 1, n: 2, summary: "GET /x", deadEnd: true },
      { type: "run", run: 1, total: 2, verdict: "solved", actions: 2 },
      { type: "action", run: 2, n: 1, summary: "GET /", deadEnd: false },
    ])
    expect(state.runs.map((run) => [run.run, run.total, run.verdict, run.actions.length])).toEqual([[1, 2, "solved", 2], [2, 0, null, 1]])
    expect(state.runs[0].actions[0]).toEqual({ n: 1, summary: "GET /", deadEnd: false, thought: "look" })
  })

  it("keeps the expiry time when a later status has none", () => {
    const state = play([{ type: "status", status: "talking", expiresAt: "2026-11-13T20:00:00Z" }, { type: "status", status: "ready" }])
    expect(state.status).toBe("ready")
    expect(state.expiresAt).toBe("2026-11-13T20:00:00Z")
  })

  it("refuses messages while the work runs and after the session is closed", () => {
    expect(canSend(play([{ type: "status", status: "working" }]))).toBe(false)
    expect(canSend(play([{ type: "status", status: "closed" }]))).toBe(false)
    expect(canSend(play([{ type: "status", status: "done" }]))).toBe(true)
  })
})
