import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createMockSource, type DemoScenario } from "./mockSource"
import type { AssistantEvent } from "./types"

/** Plays a whole session of the scripted source: two messages, the start, the work. */
async function play(scenario: DemoScenario) {
  const source = createMockSource(scenario)
  const events: AssistantEvent[] = []
  const id = await source.open()
  source.subscribe(id, 0, (event) => events.push(event), () => {})
  for (const text of ["first", "second"]) {
    await source.send(id, text)
    await vi.runAllTimersAsync()
  }
  await source.start(id)
  await vi.runAllTimersAsync()
  const plan = events.flatMap((event) => event.type === "plan" ? [event.steps] : [])[0]
  const kind = events.flatMap((event) => event.type === "spec" ? [event.spec.kind] : [])[0]
  const done = events.flatMap((event) => event.type === "step" && event.status === "done" ? [event.key] : [])
  const last = events.flatMap((event) => event.type === "status" ? [event.status] : []).at(-1)
  const measure = events.flatMap((event) => event.type === "measure" ? [event.measure] : [])[0]
  return { plan, kind, done, last, measure }
}

describe("the scripted assistant", () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it.each([
    ["static", "static", ["author", "solve", "archive"]],
    ["auto", "dynamic", ["author", "build", "exploit", "solve", "archive"]],
    ["live", "dynamic", ["author", "provision", "configure", "snapshot", "exploit", "solve", "archive"]],
    ["trivial", "dynamic", ["author", "build", "exploit", "solve", "archive"]],
  ] as const)("goes through the stages of a %s task", async (scenario, kind, plan) => {
    const session = await play(scenario)
    expect(session.kind).toBe(kind)
    expect(session.plan).toEqual(plan)
    expect(session.done).toEqual(plan)
    expect(session.last).toBe("done")
    expect(session.measure?.trivial).toBe(scenario === "trivial")
  })

  it("stops at the state that could not be saved", async () => {
    const session = await play("fail")
    expect(session.done).toEqual(["author", "provision", "configure"])
    expect(session.last).toBe("failed")
    expect(session.measure).toBeUndefined()
  })
})
