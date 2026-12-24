import { describe, expect, it, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import type { AssistantEvent, AssistantEventBody } from "@/api/assistant/types"
import { applyEvent, EMPTY_SESSION } from "@/lib/assistant/session"
import { WorkPane } from "./WorkPane"

vi.mock("@/i18n/t", () => ({ t: (key: string, vars?: Record<string, unknown>) => vars ? `${key} ${JSON.stringify(vars)}` : key }))

function session(bodies: AssistantEventBody[]) {
  return bodies.reduce((state, body, index) => applyEvent(state, { ...body, seq: index + 1 } as AssistantEvent), EMPTY_SESSION)
}

const SPEC = { name: "Notes", story: "A story", kind: "dynamic", category: "web", difficulty: "medium", tags: ["web", "token"] }
const NOOP = { onStart: () => {}, onStop: () => {}, onDownload: () => {}, onSave: () => {}, starting: false, stopping: false, downloading: false, saving: false }

describe("WorkPane", () => {
  it("is an empty state until the task is described", () => {
    render(<WorkPane state={EMPTY_SESSION} {...NOOP} />)
    expect(screen.getByText("exercises.assistant.work.empty")).toBeInTheDocument()
    expect(screen.queryByRole("button")).toBeNull()
  })

  it("offers to start once the description is ready, and to stop while working", () => {
    const ready = session([{ type: "spec", spec: SPEC }, { type: "status", status: "ready" }])
    const { rerender } = render(<WorkPane state={ready} {...NOOP} />)
    expect(screen.getByRole("button", { name: "exercises.assistant.start" })).toBeEnabled()
    const working = session([{ type: "spec", spec: SPEC }, { type: "status", status: "working" }, { type: "plan", steps: ["measure"] }])
    rerender(<WorkPane state={working} {...NOOP} />)
    expect(screen.getByRole("button", { name: "exercises.assistant.stop" })).toBeEnabled()
    expect(screen.queryByRole("button", { name: "exercises.assistant.start" })).toBeNull()
  })

  it("shows why a stage failed without a click and offers another attempt", () => {
    const state = session([
      { type: "spec", spec: SPEC }, { type: "plan", steps: ["app", "environment"] },
      { type: "step", key: "environment", status: "running", at: 1 }, { type: "log", key: "environment", line: "boom" },
      { type: "step", key: "environment", status: "failed", at: 2, error: "image did not build" }, { type: "status", status: "failed" },
    ])
    render(<WorkPane state={state} {...NOOP} />)
    expect(screen.getByRole("alert")).toHaveTextContent("image did not build")
    expect(screen.getByText("boom")).toBeVisible()
    expect(screen.getByRole("button", { name: "exercises.assistant.startAgain" })).toBeEnabled()
  })

  it("draws only the stages the plan names", () => {
    const state = session([{ type: "spec", spec: SPEC }, { type: "plan", steps: ["measure"] }])
    render(<WorkPane state={state} {...NOOP} />)
    expect(screen.getAllByRole("listitem")).toHaveLength(1)
    expect(screen.getByText("exercises.assistant.step.measure")).toBeInTheDocument()
  })

  it("marks a run that broke for an outside reason as not counted, not as an outcome", () => {
    const state = session([
      { type: "spec", spec: SPEC }, { type: "plan", steps: ["test"] }, { type: "step", key: "test", status: "running", at: 1 },
      { type: "run", run: 1, total: 2 }, { type: "action", run: 1, n: 1, summary: "GET /", deadEnd: false },
      { type: "run", run: 1, total: 2, verdict: "excluded" },
    ])
    render(<WorkPane state={state} {...NOOP} />)
    expect(screen.getByText(/exercises\.assistant\.verdict\.excluded/)).toBeInTheDocument()
    expect(screen.queryByText(/verdict\.(stalled|gave_up|out_of_budget)/)).toBeNull()
  })

  it("shows the measurement open, with the estimate note, the warning and the tester version", () => {
    const state = session([
      { type: "spec", spec: SPEC }, { type: "plan", steps: ["measure"] }, { type: "step", key: "measure", status: "done", at: 1 },
      { type: "measure", measure: { runs: 3, solved: 3, actionsMedian: 2, band: "foundation", calibrated: false, trivial: true, solverVersion: "v7" } },
    ])
    render(<WorkPane state={state} {...NOOP} />)
    expect(screen.getByText("foundation")).toBeVisible()
    expect(screen.getByText("v7")).toBeVisible()
    expect(screen.getByText("exercises.assistant.measure.provisional")).toBeVisible()
    expect(screen.getByRole("status")).toHaveTextContent("exercises.assistant.measure.trivial")
  })

  it("offers the archive when there is one", () => {
    const state = session([{ type: "spec", spec: SPEC }, { type: "archive", name: "notes.zip", size: 151_300_000 }, { type: "status", status: "done" }])
    render(<WorkPane state={state} {...NOOP} />)
    expect(screen.getByText("notes.zip")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "exercises.assistant.download" })).toBeEnabled()
    expect(screen.getByRole("button", { name: "exercises.assistant.save" })).toBeEnabled()
  })

  it("links to the task once it is in the catalog, instead of offering to save again", () => {
    const state = session([
      { type: "spec", spec: SPEC }, { type: "archive", name: "notes.zip", size: 1 }, { type: "status", status: "done" },
      { type: "saved", exerciseId: "abc" },
    ])
    render(<WorkPane state={state} {...NOOP} />)
    expect(screen.queryByRole("button", { name: "exercises.assistant.save" })).toBeNull()
    expect(screen.getByRole("link", { name: "exercises.assistant.saved.open" })).toHaveAttribute("href", "/detail?id=abc")
  })

  it("shows a stage it has no name for by its key", () => {
    const state = session([{ type: "spec", spec: SPEC }, { type: "plan", steps: ["measure", "lab_check"] }])
    render(<WorkPane state={state} {...NOOP} />)
    expect(screen.getByText("lab_check")).toBeInTheDocument()
  })
})
