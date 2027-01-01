import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

const push = vi.fn()
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }))
vi.mock("@/i18n/t", () => ({ t: (key: string) => key }))
vi.mock("@/api/exercises/catalog", () => ({ createExercise: vi.fn(), listExerciseTags: vi.fn().mockResolvedValue([]) }))
vi.mock("@/api/exercises/versions", async (original) => ({ ...(await original<object>()), saveDraft: vi.fn() }))
// Lexical does not type in jsdom: a textarea stands in and emits a document.
vi.mock("@/components/editor/RichTextEditor", () => ({
  default: ({ ariaLabel, onChange }: { ariaLabel: string; onChange: (state: unknown) => void }) =>
    <textarea aria-label={ariaLabel} onChange={(event) => onChange({ root: { type: "root", children: [{ type: "paragraph", children: [{ type: "text", text: event.target.value }] }] } })} />,
}))

import type { ExerciseAccess } from "@/api/exercises/access"
import { createExercise } from "@/api/exercises/catalog"
import { saveDraft } from "@/api/exercises/versions"
import { ModuleWizard } from "./ModuleWizard"

const access: ExerciseAccess = { IsAdmin: true, CanCreateCatalog: true, CanPublish: true, CanDelete: true, CanExport: true, CanImport: true, HasModuleGrants: false, Events: [] }
const next = () => fireEvent.click(screen.getByRole("button", { name: "ui.wizard.next" }))
const create = () => fireEvent.click(screen.getByRole("button", { name: "exercises.create.submit" }))
const type = (label: RegExp | string, value: string) => fireEvent.change(screen.getByRole("textbox", { name: label }), { target: { value } })

function toTask() {
  render(<ModuleWizard access={access} eventId={null} userId="u1" brain={false} canImport={false} onImport={vi.fn()} onClose={vi.fn()} />)
  type(/admin\.ex\.field\.name/, "Web basics")
  next()
  type(/exercises\.create\.taskName/, "Find the flag")
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(createExercise).mockResolvedValue({ ID: "ex1", DraftRevision: "r1" } as never)
  vi.mocked(saveDraft).mockResolvedValue({} as never)
})

describe("ModuleWizard: the ways", () => {
  const show = (onImport = vi.fn()) => render(<ModuleWizard access={access} eventId={null} userId="u1" brain canImport onImport={onImport} onClose={vi.fn()} />)
  const way = (name: string) => screen.getByRole("button", { name: new RegExp(`^exercises\\.create\\.way\\.${name}`) })

  it("goes on at a press, with no «Next» and nothing chosen before", () => {
    const onImport = vi.fn()
    show(onImport)
    expect(screen.queryByRole("button", { name: "ui.wizard.next" })).toBeNull()
    expect(screen.queryByRole("radio")).toBeNull()
    fireEvent.click(way("archive"))
    expect(onImport).toHaveBeenCalled()
  })

  it("walks the rows with the arrows and comes back to them from the first step", () => {
    show()
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "ArrowDown" })
    expect(document.activeElement).toBe(way("own"))
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "ArrowUp" })
    expect(document.activeElement).toBe(way("archive"))
    fireEvent.click(way("own"))
    fireEvent.click(screen.getByRole("button", { name: "ui.wizard.back" }))
    expect(way("own")).toBeInTheDocument()
  })
})

describe("ModuleWizard: leaving with something typed", () => {
  const esc = (target: Element) => fireEvent.keyDown(target, { key: "Escape" })
  function open() {
    const onClose = vi.fn()
    render(<ModuleWizard access={access} eventId={null} userId="u1" brain={false} canImport={false} onImport={vi.fn()} onClose={onClose} />)
    return onClose
  }

  it("asks on Esc and keeps what is typed", () => {
    const onClose = open()
    type(/admin\.ex\.field\.name/, "Web basics")
    esc(screen.getByRole("textbox", { name: /admin\.ex\.field\.name/ }))
    expect(screen.getByText("ui.wizard.discard.title")).toBeInTheDocument()
    expect(onClose).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole("button", { name: "confirm.cancel" }))
    expect(screen.getByRole("textbox", { name: /admin\.ex\.field\.name/ })).toHaveValue("Web basics")
  })

  it("closes at once when nothing is typed", () => {
    const onClose = open()
    esc(screen.getByRole("textbox", { name: /admin\.ex\.field\.name/ }))
    expect(onClose).toHaveBeenCalledOnce()
  })
})

describe("ModuleWizard: the first task", () => {
  it("is saved with its text and flag, and the module opens for editing", async () => {
    toTask()
    type("admin.exTask.description", "Look at the headers")
    type(/ed\.b\.kind\.flag/, "  ICE{first}  ")
    create()
    await waitFor(() => expect(push).toHaveBeenCalled())
    const [id, draft, revision] = vi.mocked(saveDraft).mock.calls[0]
    expect([id, revision]).toEqual(["ex1", "r1"])
    const [task] = draft.Variants[0].Tasks
    expect(task.Name).toBe("Find the flag")
    expect(JSON.stringify(task.Description)).toContain("Look at the headers")
    expect(task.Check?.Answer?.Values).toEqual(["ICE{first}"])
    expect(push).toHaveBeenCalledWith(expect.stringContaining("edit=1"))
  })

  it("stays on the step with a wrong flag, says why at the field and creates nothing", () => {
    toTask()
    type(/ed\.b\.kind\.flag/, "not a flag")
    create()
    const field = screen.getByRole("textbox", { name: /ed\.b\.kind\.flag/ })
    expect(field).toHaveAttribute("aria-invalid", "true")
    expect(screen.getByRole("alert")).toHaveAttribute("id", field.getAttribute("aria-describedby"))
    expect(createExercise).not.toHaveBeenCalled()
    fireEvent.change(field, { target: { value: "" } })
    expect(screen.queryByRole("alert")).not.toBeInTheDocument()
  })

  it("can be left without a flag", async () => {
    toTask()
    create()
    await waitFor(() => expect(saveDraft).toHaveBeenCalled())
    expect(vi.mocked(saveDraft).mock.calls[0][1].Variants[0].Tasks[0].Check?.Answer?.Values ?? []).toEqual([])
  })
})
