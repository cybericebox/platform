import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, render, screen } from "@testing-library/react"
import { AccessProvider, useExerciseAccess } from "./AccessContext"
import { recall, remember, cacheGeneration } from "@/lib/pageCache"
import { RECHECK_AFTER_MS } from "@/lib/useRole"
import { getExerciseAccess, type ExerciseAccess } from "@/api/exercises/access"

vi.mock("@/api/exercises/access", async (original) => ({ ...(await original<typeof import("@/api/exercises/access")>()), getExerciseAccess: vi.fn() }))

const access = (events: string[]) => ({ IsAdmin: false, Events: events.map((ID) => ({ ID })) }) as unknown as ExerciseAccess

const seen: (ExerciseAccess | null)[] = []
function State() {
  const { access: held, version } = useExerciseAccess()
  if (seen[seen.length - 1] !== held) seen.push(held)
  return <span data-testid="state">{held ? `${held.Events.map((event) => event.ID).join()}#${version}` : "none"}</span>
}

async function comeBack() {
  vi.setSystemTime(Date.now() + RECHECK_AFTER_MS + 1)
  await act(async () => { window.dispatchEvent(new Event("focus")) })
}

beforeEach(() => vi.useFakeTimers({ toFake: ["Date"] }))
afterEach(() => { vi.useRealTimers(); vi.mocked(getExerciseAccess).mockReset() })

describe("what was read belongs to the rights it was read with", () => {
  async function open() {
    vi.mocked(getExerciseAccess).mockResolvedValue(access(["e1", "e2"]))
    render(<AccessProvider><State /></AccessProvider>)
    await screen.findByText("e1,e2#0")
    remember("catalog:rows", "tasks of e1 and e2", cacheGeneration())
  }

  it("keeps it while the rights are the same", async () => {
    await open()
    await comeBack()
    expect(screen.getByTestId("state")).toHaveTextContent("e1,e2#0")
    expect(recall("catalog:rows")).toBe("tasks of e1 and e2")
  })

  it("keeps the very same rights object, so nothing built on it is read again", async () => {
    await open()
    seen.length = 0
    vi.mocked(getExerciseAccess).mockResolvedValue(access(["e1", "e2"]))
    await comeBack()
    expect(seen).toHaveLength(0)
  })

  it("drops it when access to an event is lost", async () => {
    await open()
    vi.mocked(getExerciseAccess).mockResolvedValue(access(["e1"]))
    await comeBack()
    expect(screen.getByTestId("state")).toHaveTextContent("e1#1")
    expect(recall("catalog:rows")).toBeUndefined()
  })

  it("goes on with the page when an event is added", async () => {
    await open()
    vi.mocked(getExerciseAccess).mockResolvedValue(access(["e1", "e2", "e3"]))
    await comeBack()
    expect(screen.getByTestId("state")).toHaveTextContent("e1,e2,e3#0")
    expect(recall("catalog:rows")).toBe("tasks of e1 and e2")
  })

  it("keeps the page when a re-check does not get through", async () => {
    await open()
    vi.mocked(getExerciseAccess).mockRejectedValue(new Error("boom"))
    await comeBack()
    expect(screen.getByTestId("state")).toHaveTextContent("e1,e2#0")
  })
})
