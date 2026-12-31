import { describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, within } from "@testing-library/react"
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
  it("offers to start once the description is ready, and to stop while working", () => {
    const ready = session([{ type: "spec", spec: SPEC }, { type: "status", status: "ready" }])
    const { rerender } = render(<WorkPane view="steps" state={ready} {...NOOP} />)
    expect(screen.getByRole("button", { name: "exercises.assistant.start" })).toBeEnabled()
    const working = session([{ type: "spec", spec: SPEC }, { type: "status", status: "working" }, { type: "plan", steps: ["solve"] }])
    rerender(<WorkPane view="steps" state={working} {...NOOP} />)
    expect(screen.getByRole("button", { name: "exercises.assistant.stop" })).toBeEnabled()
    expect(screen.queryByRole("button", { name: "exercises.assistant.start" })).toBeNull()
  })

  it("shows why a stage failed without a click and offers another attempt", () => {
    const state = session([
      { type: "spec", spec: SPEC }, { type: "plan", steps: ["app", "environment"] },
      { type: "step", key: "environment", status: "running", at: 1 }, { type: "log", key: "environment", line: "boom" },
      { type: "step", key: "environment", status: "failed", at: 2, error: "image did not build" }, { type: "status", status: "failed" },
    ])
    render(<WorkPane view="steps" state={state} {...NOOP} />)
    expect(screen.getByRole("alert")).toHaveTextContent("image did not build")
    expect(screen.getByText("boom")).toBeVisible()
    expect(screen.getByRole("button", { name: "exercises.assistant.startAgain" })).toBeEnabled()
  })

  it("only proposes the check the chat asks for: the author starts it, once the module is in the catalogue", () => {
    const made: AssistantEventBody[] = [{ type: "spec", spec: SPEC }, { type: "archive", name: "m.zip", size: 1 }, { type: "status", status: "done" }, { type: "check_asked", tasks: [] }]
    const start = vi.fn()
    const { rerender } = render(<WorkPane view="module" state={session(made)} {...NOOP} solve={{ card: null }} />)
    expect(screen.getByText("exercises.solve.askedUnsaved")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "exercises.solve.action" })).toBeNull()
    const saved = [...made, { type: "saved", exerciseId: "e1" } as const]
    rerender(<WorkPane view="module" state={session(saved)} {...NOOP} solve={{ start, card: null }} />)
    expect(screen.getByText("exercises.solve.asked")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "exercises.solve.action" }))
    expect(start).toHaveBeenCalledOnce()
    // Told how it went, the chat asks no more; without a solver nothing is offered.
    rerender(<WorkPane view="module" state={session([...saved, { type: "check" }])} {...NOOP} solve={{ card: null }} />)
    expect(screen.queryByText(/exercises\.solve/)).toBeNull()
  })

  it("draws only the stages the plan names", () => {
    const state = session([{ type: "spec", spec: SPEC }, { type: "plan", steps: ["solve"] }])
    render(<WorkPane view="steps" state={state} {...NOOP} />)
    expect(screen.getAllByRole("listitem")).toHaveLength(1)
    expect(screen.getByText("exercises.assistant.step.solve")).toBeInTheDocument()
  })

  it("marks a run that broke for an outside reason as not counted, not as an outcome", () => {
    const state = session([
      { type: "spec", spec: SPEC }, { type: "plan", steps: ["solve"] }, { type: "step", key: "solve", status: "running", at: 1 },
      { type: "run", run: 1, total: 2 }, { type: "action", run: 1, n: 1, summary: "GET /", deadEnd: false },
      { type: "run", run: 1, total: 2, verdict: "excluded" },
    ])
    render(<WorkPane view="steps" state={state} {...NOOP} />)
    expect(screen.getByText(/exercises\.assistant\.verdict\.excluded/)).toBeInTheDocument()
    expect(screen.queryByText(/verdict\.(stalled|gave_up|out_of_budget)/)).toBeNull()
  })

  const measured = (trivial: boolean) => session([
    { type: "spec", spec: SPEC }, { type: "plan", steps: ["solve"] }, { type: "step", key: "solve", status: "running", at: 1 },
    { type: "run", run: 1, total: 1 }, { type: "run", run: 1, total: 1, verdict: "solved", actions: 2 },
    { type: "measure", measure: { runs: 3, solved: 3, actionsMedian: 2, band: "foundation", calibrated: false, trivial, solverVersion: "v7" } },
    { type: "step", key: "solve", status: "done", at: 2 },
  ])

  it("opens the measurement at the solve stage when the level is in doubt, with the runs under it", () => {
    render(<WorkPane view="steps" state={measured(true)} {...NOOP} />)
    expect(screen.getByText("foundation")).toBeVisible()
    expect(screen.getByText("v7")).toBeVisible()
    expect(screen.getByText("exercises.assistant.measure.provisional")).toBeVisible()
    expect(screen.getByRole("status")).toHaveTextContent("exercises.assistant.measure.trivial")
    expect(screen.getByText(/exercises\.assistant\.verdict\.solved/)).toBeVisible()
  })

  it("keeps a measurement without doubt one click away", () => {
    render(<WorkPane view="steps" state={measured(false)} {...NOOP} />)
    expect(screen.queryByText("foundation")).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: /exercises\.assistant\.step\.solve/ }))
    expect(screen.getByText("foundation")).toBeVisible()
  })

  it("offers the archive when there is one", () => {
    const state = session([{ type: "spec", spec: SPEC }, { type: "archive", name: "notes.zip", size: 151_300_000 }, { type: "status", status: "done" }])
    render(<WorkPane view="module" state={state} {...NOOP} />)
    expect(screen.getByText("notes.zip")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "exercises.assistant.download" })).toBeEnabled()
    expect(screen.getByRole("button", { name: "exercises.assistant.save" })).toBeEnabled()
  })

  it("lists the tasks of a module and shows no empty marks", () => {
    const spec = { ...SPEC, kind: "", category: "", difficulty: "", tags: ["http"], tasks: [
      { kind: "theory" as const, name: "Methods", answer: "", difficulty: "", needs: [] }, { kind: "practice" as const, name: "Status codes", answer: "one", difficulty: "easy", needs: [] },
    ] }
    render(<WorkPane view="module" state={session([{ type: "spec", spec }, { type: "status", status: "ready" }])} {...NOOP} />)
    expect(within(screen.getByRole("list", { name: "exercises.assistant.tasks" })).getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "1Methodsed.b.kind.theory", expect.stringMatching(/^2Status codesed\.b\.kind\.one · /),
    ])
    expect(screen.queryByText(/assistant\.declared/)).toBeNull()
  })

  it("says what a task still needs", () => {
    const spec = { ...SPEC, tasks: [{ kind: "practice" as const, name: "Shop", answer: "flag", difficulty: "easy", needs: ["machine" as const] }] }
    render(<WorkPane view="module" state={session([{ type: "spec", spec }, { type: "status", status: "ready" }])} {...NOOP} />)
    expect(screen.getByRole("listitem")).toHaveTextContent("exercises.assistant.needs.machine")
    expect(screen.getByRole("status")).toHaveTextContent("exercises.assistant.needs")
  })

  it("speaks of changes when a module of the catalog is being edited", () => {
    const opened: AssistantEventBody = { type: "message", id: "a1", role: "assistant", text: "opened", code: "edit_loaded" }
    const ready = session([opened, { type: "spec", spec: SPEC }, { type: "status", status: "ready" }])
    const { rerender } = render(<WorkPane view="module" state={ready} {...NOOP} />)
    expect(screen.getByRole("button", { name: "exercises.assistant.edit.start" })).toBeEnabled()
    const done = session([opened, { type: "spec", spec: SPEC }, { type: "archive", name: "notes.zip", size: 1 }, { type: "status", status: "done" }])
    rerender(<WorkPane view="module" state={done} {...NOOP} />)
    expect(screen.getByRole("button", { name: "exercises.assistant.edit.save" })).toBeEnabled()
  })

  it("links to the task once it is in the catalog, instead of offering to save again", () => {
    const state = session([
      { type: "spec", spec: SPEC }, { type: "archive", name: "notes.zip", size: 1 }, { type: "status", status: "done" },
      { type: "saved", exerciseId: "abc" },
    ])
    render(<WorkPane view="module" state={state} {...NOOP} />)
    expect(screen.queryByRole("button", { name: "exercises.assistant.save" })).toBeNull()
    expect(screen.getByRole("link", { name: "exercises.assistant.saved.open" })).toHaveAttribute("href", "/detail?id=abc")
  })

  it("shows a stage it has no name for by its key", () => {
    const state = session([{ type: "spec", spec: SPEC }, { type: "plan", steps: ["solve", "lab_check"] }])
    render(<WorkPane view="steps" state={state} {...NOOP} />)
    expect(screen.getByText("lab_check")).toBeInTheDocument()
  })
})
