import { describe, expect, it } from "vitest"
import { readSse, type SseFrame } from "./sse"
import { fromWire } from "./wire"

function stream(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder()
  return new ReadableStream({
    start(controller) {
      chunks.forEach((chunk) => controller.enqueue(encoder.encode(chunk)))
      controller.close()
    },
  })
}

async function frames(chunks: string[]): Promise<SseFrame[]> {
  const out: SseFrame[] = []
  await readSse(stream(chunks), (frame) => out.push(frame))
  return out
}

describe("readSse", () => {
  it("reads events, joins data lines and skips comments", async () => {
    expect(await frames(["id: 1\nevent: delta\ndata: {\"a\":1}\n\n: keep-alive\n\nid: 2\nevent: log\ndata: one\ndata: two\n\n"])).toEqual([
      { id: "1", event: "delta", data: "{\"a\":1}" },
      { id: "2", event: "log", data: "one\ntwo" },
    ])
  })

  it("puts together an event that arrives in pieces, with any line ending", async () => {
    expect(await frames(["id: 7\r", "\nevent: sta", "tus\r\ndata: {\"status\"", ":\"ready\"}\r\n\r", "\n"])).toEqual([
      { id: "7", event: "status", data: "{\"status\":\"ready\"}" },
    ])
  })

  it("does not split a character that is cut between two chunks", async () => {
    const bytes = new TextEncoder().encode("id: 1\nevent: delta\ndata: ї\n\n")
    const cut = bytes.indexOf(0xd1) + 1
    const out: SseFrame[] = []
    await readSse(new ReadableStream({
      start(controller) {
        controller.enqueue(bytes.slice(0, cut))
        controller.enqueue(bytes.slice(cut))
        controller.close()
      },
    }), (frame) => out.push(frame))
    expect(out[0].data).toBe("ї")
  })

  it("drops an event the stream ended in the middle of", async () => {
    expect(await frames(["id: 1\nevent: delta\ndata: whole\n\nid: 2\nevent: delta\ndata: half"])).toHaveLength(1)
  })
})

const frame = (id: string | null, event: string, data: unknown): SseFrame => ({ id, event, data: typeof data === "string" ? data : JSON.stringify(data) })

describe("fromWire", () => {
  it("reads that the chat proposes a check, for the named tasks or for all", () => {
    expect(fromWire(frame("3", "check_asked", { tasks: ["One", 2] }))).toEqual({ seq: 3, type: "check_asked", tasks: ["One"] })
    expect(fromWire(frame("4", "check_asked", {}))).toEqual({ seq: 4, type: "check_asked", tasks: [] })
    expect(fromWire(frame("5", "check", { id: "c", tasks: [] }))).toEqual({ seq: 5, type: "check" })
  })

  it("takes the sequence number from the frame id", () => {
    expect(fromWire(frame("12", "delta", { id: "a1", text: "hi" }))).toEqual({ seq: 12, type: "delta", id: "a1", text: "hi" })
  })

  it("renames the service's fields", () => {
    expect(fromWire(frame("1", "status", { status: "talking", expires_at: "2026-11-13T20:00:00Z" }))).toEqual({ seq: 1, type: "status", status: "talking", expiresAt: "2026-11-13T20:00:00Z" })
    expect(fromWire(frame("2", "action", { run: 1, n: 3, summary: "GET /", dead_end: true, thought: "t" }))).toEqual({ seq: 2, type: "action", run: 1, n: 3, summary: "GET /", deadEnd: true, thought: "t" })
    expect(fromWire(frame("3", "measure", { runs: 10, solved: 6, actions_median: 18, band: "medium", calibrated: true, ai_trivial: false, solver_version: "v3", effort: 30 })))
      .toEqual({ seq: 3, type: "measure", measure: { runs: 10, solved: 6, actionsMedian: 18, band: "medium", calibrated: true, trivial: false, solverVersion: "v3" } })
    expect(fromWire(frame("4", "saved", { exercise_id: "abc" }))).toEqual({ seq: 4, type: "saved", exerciseId: "abc" })
  })

  it("keeps a measurement with no solved run as no median, not as zero", () => {
    const event = fromWire(frame("1", "measure", { runs: 3, solved: 0, actions_median: null, band: "elite" }))
    expect(event).toMatchObject({ measure: { actionsMedian: null, calibrated: false, trivial: false } })
  })

  it("carries the number of attempts left out, and nothing when there were none", () => {
    expect(fromWire(frame("1", "measure", { runs: 9, solved: 5, band: "medium", excluded: 1 }))).toMatchObject({ measure: { excluded: 1 } })
    const none = fromWire(frame("1", "measure", { runs: 10, solved: 5, band: "medium", excluded: 0 }))
    expect(none?.type === "measure" && none.measure.excluded).toBeUndefined()
  })

  it("folds the three budget verdicts into one and marks an endpoint failure as not counted", () => {
    const verdict = (value: string) => {
      const event = fromWire(frame("1", "run", { run: 1, total: 3, verdict: value }))
      return event?.type === "run" ? event.verdict : "no event"
    }
    expect(["budget_actions", "budget_tokens", "budget_time"].map(verdict)).toEqual(["out_of_budget", "out_of_budget", "out_of_budget"])
    expect(verdict("inference_error")).toBe("excluded")
    expect(["solved", "gave_up", "wrong_answers", "stalled", "refused", "done", "stopped"].map(verdict)).toEqual(["solved", "gave_up", "wrong_answers", "stalled", "refused", "done", "stopped"])
    // A run that has only started carries no verdict, and neither does one with a verdict the page does not know.
    expect(verdict("")).toBeUndefined()
    expect(verdict("something_new")).toBeUndefined()
  })

  it("keeps the stages the service names, known or not", () => {
    expect(fromWire(frame("1", "plan", { steps: ["measure", "lab_check"] }))).toEqual({ seq: 1, type: "plan", steps: ["measure", "lab_check"] })
  })

  it("has no use for what it cannot place", () => {
    expect(fromWire(frame("1", "future_event", { a: 1 }))).toBeNull()
    expect(fromWire(frame(null, "delta", { id: "a", text: "x" }))).toBeNull()
    expect(fromWire(frame("0", "delta", { id: "a", text: "x" }))).toBeNull()
    expect(fromWire(frame("x", "delta", { id: "a", text: "x" }))).toBeNull()
    expect(fromWire(frame("1", "delta", "not json"))).toBeNull()
    expect(fromWire(frame("1", "delta", "[1]"))).toBeNull()
    expect(fromWire(frame("1", "status", { status: "exploded" }))).toBeNull()
    expect(fromWire(frame("1", "message", { id: "m", role: "system", text: "x" }))).toBeNull()
    expect(fromWire(frame("1", "saved", {}))).toBeNull()
  })

  it("reads the tasks of a module, without those that have no name, and none for a single exercise", () => {
    const event = fromWire(frame("1", "spec", { name: "HTTP", tasks: [{ kind: "theory", name: "Methods" }, { kind: "practice", name: "Codes", answer: "one", difficulty: "easy", needs: ["machine", "magic"] }, { kind: "practice" }, null] }))
    expect(event).toMatchObject({ spec: { tasks: [{ kind: "theory", name: "Methods", answer: "", difficulty: "", needs: [] }, { kind: "practice", name: "Codes", answer: "one", difficulty: "easy", needs: ["machine"] }] } })
    expect(fromWire(frame("2", "spec", { name: "Notes" }))).toMatchObject({ spec: { tasks: undefined } })
  })

  it("reads a failed save and its code", () => {
    expect(fromWire(frame("3", "save_failed", { code: "90201" }))).toEqual({ seq: 3, type: "save_failed", code: "90201" })
  })

  it("reads the attachment list and leaves out entries without an id", () => {
    expect(fromWire(frame("1", "attachments", { files: [{ id: "f1", name: "a.txt", size: 10 }, { name: "broken" }, null] })))
      .toEqual({ seq: 1, type: "attachments", files: [{ id: "f1", name: "a.txt", size: 10 }] })
  })
})
