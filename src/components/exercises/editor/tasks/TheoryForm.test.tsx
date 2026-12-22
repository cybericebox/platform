import { describe, expect, it, vi } from "vitest"
import { act, fireEvent, screen, waitFor } from "@testing-library/react"

const api = vi.hoisted(() => ({ upload: vi.fn(), check: vi.fn() }))
vi.mock("@/api/exercises/files", async (original) => ({ ...await original<typeof import("@/api/exercises/files")>(), uploadExerciseAttachment: api.upload }))
vi.mock("@/api/exercises/answerCheck", () => ({ checkAnswer: api.check }))

vi.mock("@/i18n/t", () => ({ t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key}${JSON.stringify(vars)}` : key) }))
vi.mock("@/api/exercises/flagPolicy", () => ({ getFlagPolicy: () => Promise.resolve({ WarningBits: 20, RandomBits: 64, RandomHexLength: 16 }) }))
vi.mock("@/api/me/draftKey", () => ({ fetchDraftKey: vi.fn(() => Promise.reject(new TypeError("Failed to fetch"))) }))

import { TasksView } from "."
import { flagTask, renderInEditor } from "./harness"

const addTheory = () => {
  fireEvent.pointerDown(screen.getByRole("button", { name: "ed.b.rail.add" }), { button: 0, ctrlKey: false })
  fireEvent.click(screen.getByRole("menuitem", { name: "ed.b.kind.theory" }))
}

describe("a theory task", () => {
  it("is added to every variant, takes a video by link and asks for no answer", () => {
    const { values } = renderInEditor(<TasksView />, { variants: [{ tasks: [flagTask("task_1", "First")] }, { tasks: [flagTask("task_1", "First")] }] })
    addTheory()
    expect(values().Variants.map((variant) => variant.Tasks[1].Kind)).toEqual(["theory", "theory"])
    expect(screen.queryByTestId("check-section")).toBeNull()
    expect(screen.queryByLabelText("admin.exTask.difficulty")).toBeNull()
    expect(screen.queryByTestId("attachment-file-input")).toBeNull()

    fireEvent.pointerDown(screen.getByRole("button", { name: "ed.b.block.add" }), { button: 0, ctrlKey: false })
    fireEvent.click(screen.getByRole("menuitem", { name: "ed.b.block.embed" }))
    fireEvent.change(screen.getByLabelText("ed.b.block.link"), { target: { value: "https://youtu.be/dQw4w9WgXcQ" } })
    expect(values().Variants.map((variant) => variant.Tasks[1].Content.map((block) => block.Url))).toEqual([["https://youtu.be/dQw4w9WgXcQ"], ["https://youtu.be/dQw4w9WgXcQ"]])
    expect(screen.queryByText("ed.b.val.videoLink")).toBeNull()
  })
})

describe("an upload that finishes late", () => {
  it("lands in its own block after a move and is dropped when the block is gone", async () => {
    const done: ((file: { FileID: string; Name: string; Size: number }) => void)[] = []
    api.upload.mockImplementation(() => new Promise((resolve) => { done.push(resolve) }))
    const { values } = renderInEditor(<TasksView />, { variants: [{ tasks: [flagTask("task_1", "First")] }] })
    addTheory()
    const add = () => {
      fireEvent.pointerDown(screen.getByRole("button", { name: "ed.b.block.add" }), { button: 0, ctrlKey: false })
      fireEvent.click(screen.getByRole("menuitem", { name: "ed.b.block.file" }))
    }
    add()
    add()
    const pick = (index: number) => fireEvent.change(screen.getAllByTestId("block-file-input")[index], { target: { files: [new File(["x"], "a.txt")] } })
    pick(0)
    pick(1)
    const [first, second] = values().Variants[0].Tasks[1].Content.map((block) => block.Key)
    fireEvent.click(screen.getByRole("button", { name: 'ed.b.block.up{"n":2}' }))
    await act(async () => { done[0]({ FileID: "f-first", Name: "first.txt", Size: 1 }) })
    expect(values().Variants[0].Tasks[1].Content.map((block) => [block.Key, block.FileID])).toEqual([[second, ""], [first, "f-first"]])
    fireEvent.click(screen.getByRole("button", { name: 'ed.b.block.remove{"n":1}' }))
    await act(async () => { done[1]({ FileID: "f-second", Name: "second.txt", Size: 1 }) })
    expect(values().Variants[0].Tasks[1].Content.map((block) => block.FileID)).toEqual(["f-first"])
  })
})

describe("the files of an imported theory", () => {
  it("keeps the list of files when the task already has some", () => {
    const task = { ...flagTask("task_1", "Read"), Kind: "theory" as const, Attachments: [{ FileID: "f1", Name: "notes.txt" }] }
    renderInEditor(<TasksView />, { variants: [{ tasks: [task] }] })
    expect(screen.getByTestId("attachment-row")).toHaveTextContent("notes.txt")
  })
})

describe("a choice", () => {
  it("opens with two rows and holds one right option", () => {
    const { values } = renderInEditor(<TasksView />, { variants: [{ tasks: [flagTask("task_1", "First")] }] })
    fireEvent.pointerDown(screen.getByRole("button", { name: "ed.b.check.kindAria" }), { button: 0, ctrlKey: false })
    fireEvent.click(screen.getByRole("menuitemradio", { name: "ed.b.kind.one" }))
    const rights = screen.getAllByRole("radio", { name: /ed\.b\.options\.right/ })
    expect(rights).toHaveLength(2)
    fireEvent.click(rights[0])
    fireEvent.click(rights[1])
    expect(values().Variants[0].Tasks[0].Check.Answer.Options.map((option) => option.Correct)).toEqual([false, true])
  })
})

describe("a picture of the theory", () => {
  it("refuses another kind of file before it goes up, and shows the stored one from the API", async () => {
    api.upload.mockResolvedValue({ FileID: "f1", Name: "arp.png", Size: 1 })
    const { values } = renderInEditor(<TasksView />, { variants: [{ tasks: [flagTask("task_1", "First")] }] })
    addTheory()
    fireEvent.pointerDown(screen.getByRole("button", { name: "ed.b.block.add" }), { button: 0, ctrlKey: false })
    fireEvent.click(screen.getByRole("menuitem", { name: "ed.b.block.image" }))
    const input = screen.getByTestId("block-file-input")
    fireEvent.change(input, { target: { files: [new File(["<svg/>"], "a.svg", { type: "image/svg+xml" })] } })
    expect(screen.getByRole("alert")).toHaveTextContent("ed.b.block.imageType")
    expect(api.upload).not.toHaveBeenCalled()
    fireEvent.change(input, { target: { files: [new File(["png"], "arp.png", { type: "image/png" })] } })
    await waitFor(() => expect(values().Variants[0].Tasks[1].Content[0]).toMatchObject({ FileID: "f1", Name: "arp.png" }))
    expect(document.querySelector("img[src$='/api/exercises/files/f1/inline']")).not.toBeNull()
  })
})

describe("trying a spelling", () => {
  it("asks the server with the unsaved rules and hides the verdict once the answer changes", async () => {
    api.check.mockResolvedValue({ Match: true })
    renderInEditor(<TasksView />, { variants: [{ tasks: [flagTask("task_1", "First")] }] })
    fireEvent.pointerDown(screen.getByRole("button", { name: "ed.b.check.kindAria" }), { button: 0, ctrlKey: false })
    fireEvent.click(screen.getByRole("menuitemradio", { name: "ed.b.kind.text" }))
    fireEvent.change(screen.getByRole("textbox", { name: 'ed.b.accept.item{"n":1}' }), { target: { value: "ARP" } })
    const field = screen.getByLabelText("ed.b.tester.title")
    fireEvent.change(field, { target: { value: "arp" } })
    fireEvent.click(screen.getByRole("button", { name: "ed.b.tester.check" }))
    expect(await screen.findByText("ed.b.tester.match")).toBeInTheDocument()
    expect(api.check).toHaveBeenCalledWith({ Accept: ["ARP"], Pattern: "", IgnoreCase: false, Trim: true, Value: "arp" })
    fireEvent.change(field, { target: { value: "rarp" } })
    expect(screen.queryByText("ed.b.tester.match")).toBeNull()
  })
})
