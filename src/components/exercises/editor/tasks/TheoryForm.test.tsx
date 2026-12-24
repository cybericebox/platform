import { describe, expect, it, vi } from "vitest"
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react"

const api = vi.hoisted(() => ({ upload: vi.fn(), check: vi.fn() }))
vi.mock("@/api/exercises/files", async (original) => ({ ...await original<typeof import("@/api/exercises/files")>(), uploadExerciseAttachment: api.upload }))
vi.mock("@/api/exercises/answerCheck", () => ({ checkAnswer: api.check }))

vi.mock("@/i18n/t", () => ({ t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key}${JSON.stringify(vars)}` : key) }))
vi.mock("@/api/exercises/flagPolicy", () => ({ getFlagPolicy: () => Promise.resolve({ WarningBits: 20, RandomBits: 64, RandomHexLength: 16 }) }))
vi.mock("@/api/me/draftKey", () => ({ fetchDraftKey: vi.fn(() => Promise.reject(new TypeError("Failed to fetch"))) }))

import { TasksView } from "."
import { flagTask, renderInEditor } from "./harness"
import type { ContentDTO } from "@/api/exercises/model"
import { contentToDTO, contentToForm } from "@/lib/editor/content"
import { formatBytes } from "@/lib/formatBytes"

const addTheory = () => {
  fireEvent.click(screen.getByRole("button", { name: /ed\.b\.rail\.addKind.*theory/ }))
}

const open = (item: RegExp) => {
  fireEvent.pointerDown(screen.getByRole("button", { name: "ed.b.insert.add" }), { button: 0, ctrlKey: false })
  fireEvent.click(screen.getByRole("menuitem", { name: item }))
}
const pick = (file: File) => fireEvent.change(screen.getByTestId("theory-file-input"), { target: { files: [file] } })
const insert = (type: string) => document.querySelector<HTMLElement>(`[data-testid="theory-insert"][data-type="${type}"]`)!
const inserts = () => screen.queryAllByTestId("theory-insert")

const theory = (content: ContentDTO[]) => ({ ...flagTask("task_1", "Read"), Kind: "theory" as const, Content: content.map(contentToForm) })
const stored: ContentDTO[] = [
  { Type: "text", Doc: { root: { type: "root", version: 1, format: "", indent: 0, direction: null, children: [{ type: "paragraph", version: 1, format: "", indent: 0, direction: null, children: [{ type: "text", version: 1, text: "Intro", format: 0, detail: 0, mode: "normal", style: "" }] }] } } },
  { Type: "image", FileID: "f1", Name: "arp.png", Alt: "ARP" },
  { Type: "file", FileID: "f2", Name: "notes.zip" },
]

describe("a theory task", () => {
  it("is added to every variant, takes a video by link and asks for no answer", async () => {
    const { values } = renderInEditor(<TasksView />, { variants: [{ tasks: [flagTask("task_1", "First")] }, { tasks: [flagTask("task_1", "First")] }] })
    addTheory()
    expect(values().Variants.map((variant) => variant.Tasks[1].Kind)).toEqual(["theory", "theory"])
    expect(screen.queryByTestId("check-section")).toBeNull()
    expect(screen.queryByLabelText("admin.exTask.difficulty")).toBeNull()
    expect(screen.queryByTestId("attachment-file-input")).toBeNull()

    // The editor takes its document a tick after it mounts.
    await act(async () => {})
    open(/ed\.b\.block\.embed/)
    fireEvent.change(await screen.findByRole("textbox", { name: "ed.b.block.link" }), { target: { value: "https://youtu.be/dQw4w9WgXcQ" } })
    await waitFor(() => expect(values().Variants.map((variant) => variant.Tasks[1].Content.map((block) => block.Url))).toEqual([["https://youtu.be/dQw4w9WgXcQ"], ["https://youtu.be/dQw4w9WgXcQ"]]))
    expect(screen.queryByText("ed.b.val.videoLink")).toBeNull()
  })

  it("opens a stored module as one field without changing it, with nothing loaded from a video host", async () => {
    const content: ContentDTO[] = [...stored, { Type: "embed", Provider: "youtube", VideoID: "dQw4w9WgXcQ" }]
    const { handles, values } = renderInEditor(<TasksView />, { variants: [{ tasks: [theory(content)] }] })
    await waitFor(() => expect(inserts()).toHaveLength(3))
    expect(screen.getAllByRole("textbox", { name: "ed.b.theory.content" })).toHaveLength(1)
    expect(values().Variants[0].Tasks[0].Content.map(contentToDTO)).toEqual(content)
    expect(handles.form.formState.isDirty).toBe(false)
    expect(document.querySelector("iframe")).toBeNull()
    expect(screen.getByRole("button", { name: 'admin.exTest.downloadFile{"name":"notes.zip"}' })).toBeInTheDocument()
  })

  it("names the picture description and says what it is for", async () => {
    const { values } = renderInEditor(<TasksView />, { variants: [{ tasks: [theory(stored)] }] })
    await waitFor(() => expect(inserts()).toHaveLength(2))
    const field = within(insert("image")).getByRole("textbox", { name: "ed.b.block.alt" })
    expect(within(insert("image")).getByRole("button", { name: "ui.help" })).toHaveAccessibleDescription("ed.b.insert.alt.help")
    fireEvent.change(field, { target: { value: "Scheme" } })
    await waitFor(() => expect(values().Variants[0].Tasks[0].Content[1].Alt).toBe("Scheme"))
  })

  it("writes a removed and a moved insert into the form", async () => {
    const { values } = renderInEditor(<TasksView />, { variants: [{ tasks: [theory(stored)] }] })
    await waitFor(() => expect(inserts()).toHaveLength(2))
    const types = () => values().Variants[0].Tasks[0].Content.map((block) => block.Type)
    fireEvent.keyDown(insert("file"), { key: "ArrowUp", altKey: true })
    await waitFor(() => expect(types()).toEqual(["text", "file", "image"]))
    fireEvent.keyDown(insert("image"), { key: "Delete" })
    await waitFor(() => expect(types()).toEqual(["text", "file"]))
  })

  it("shows a server error beside its insert", async () => {
    const { handles } = renderInEditor(<TasksView />, { variants: [{ tasks: [theory(stored)] }] })
    await waitFor(() => expect(inserts()).toHaveLength(2))
    act(() => handles.form.setError("Variants.0.Tasks.0.Content.2.FileID", { type: "server", message: "Too large" }))
    await waitFor(() => expect(insert("file")).toHaveTextContent("Too large"))
    expect(insert("file")).toHaveAttribute("aria-invalid", "true")
    expect(insert("image")).not.toHaveTextContent("Too large")
  })
})

describe("an upload that finishes late", () => {
  const hold = () => {
    const done: ((file: { FileID: string; Name: string; Size: number }) => void)[] = []
    api.upload.mockReset()
    api.upload.mockImplementation(() => new Promise((resolve) => { done.push(resolve) }))
    return done
  }

  it("lands in its own insert and is dropped when the insert is gone", async () => {
    const done = hold()
    const { values } = renderInEditor(<TasksView />, { variants: [{ tasks: [theory([])] }] })
    for (const name of ["a.txt", "b.txt"]) {
      await screen.findByRole("button", { name: "ed.b.insert.add" })
      open(/ed\.b\.block\.file/)
      pick(new File(["x"], name))
      await waitFor(() => expect(inserts().at(-1)).toHaveTextContent(name))
    }
    fireEvent.keyDown(inserts()[0], { key: "Delete" })
    await waitFor(() => expect(inserts()).toHaveLength(1))
    await act(async () => { done[0]({ FileID: "f-a", Name: "a.txt", Size: 1 }); done[1]({ FileID: "f-b", Name: "b.txt", Size: 1 }) })
    await waitFor(() => expect(values().Variants[0].Tasks[0].Content.map((block) => [block.Name, block.FileID])).toEqual([["b.txt", "f-b"]]))
  })

  it("reaches its task after the author has opened another one", async () => {
    const done = hold()
    const { values } = renderInEditor(<TasksView />, { variants: [{ tasks: [theory([]), flagTask("task_2", "Second")] }] })
    await screen.findByRole("button", { name: "ed.b.insert.add" })
    open(/ed\.b\.block\.file/)
    pick(new File(["x"], "a.txt"))
    await waitFor(() => expect(values().Variants[0].Tasks[0].Content).toHaveLength(1))
    fireEvent.click(screen.getByRole("button", { name: /Second/ }))
    await act(async () => { done[0]({ FileID: "f-a", Name: "a.txt", Size: 1 }) })
    expect(values().Variants[0].Tasks[0].Content[0]).toMatchObject({ FileID: "f-a", Name: "a.txt" })
  })
})

describe("files dropped on the text", () => {
  it("land after it in the order they came", async () => {
    api.upload.mockReset()
    api.upload.mockImplementation(async (_id: string | null, file: File) => ({ FileID: `f-${file.name}`, Name: file.name, Size: 1 }))
    const { values } = renderInEditor(<TasksView />, { variants: [{ tasks: [theory([stored[0]])] }] })
    const box = await screen.findByRole("textbox", { name: "ed.b.theory.content" })
    await act(async () => {})
    const files = ["a.zip", "b.zip", "c.zip"].map((name) => new File(["x"], name))
    fireEvent.drop(box, { dataTransfer: { files, types: ["Files"], getData: () => "" } })
    await waitFor(() => expect(values().Variants[0].Tasks[0].Content.map((block) => block.Name)).toEqual(["", "a.zip", "b.zip", "c.zip"]))
  })
})

describe("what a film carries beside it", () => {
  const film: ContentDTO = { Type: "video", FileID: "v1", Name: "a.mp4" }

  it("takes a caption, a cover and subtitles, and gives each up", async () => {
    api.upload.mockReset()
    api.upload.mockImplementation(async (_id: string | null, file: File) => ({ FileID: `f-${file.name}`, Name: file.name, Size: 3 }))
    const { values } = renderInEditor(<TasksView />, { variants: [{ tasks: [theory([film])] }] })
    await waitFor(() => expect(inserts()).toHaveLength(1))
    const video = within(insert("video"))
    const block = () => values().Variants[0].Tasks[0].Content[0]
    fireEvent.change(video.getByRole("textbox", { name: "ed.b.insert.caption" }), { target: { value: "The handshake" } })
    fireEvent.click(video.getByRole("button", { name: "ed.b.insert.poster.add" }))
    pick(new File(["png"], "cover.png", { type: "image/png" }))
    await waitFor(() => expect(block().Poster).toEqual({ FileID: "f-cover.png", Name: "cover.png" }))
    fireEvent.click(video.getByRole("button", { name: "ed.b.insert.subtitles.add" }))
    pick(new File(["x"], "words.srt"))
    expect(screen.getByRole("alert")).toHaveTextContent("ed.b.block.subtitlesType")
    pick(new File(["WEBVTT"], "words.vtt"))
    await waitFor(() => expect(contentToDTO(block())).toEqual({ ...film, Caption: "The handshake", Poster: { FileID: "f-cover.png", Name: "cover.png" }, Subtitles: { FileID: "f-words.vtt", Name: "words.vtt" } }))
    fireEvent.click(video.getByRole("button", { name: "ed.b.insert.poster.remove" }))
    await waitFor(() => expect(block().Poster).toBeNull())
    expect(block().Subtitles).not.toBeNull()
  })

  it("keeps the stored ones as they are and shows the size of a file", async () => {
    const content: ContentDTO[] = [
      { ...film, Caption: "C", Poster: { FileID: "p", Name: "p.png" }, Subtitles: { FileID: "s", Name: "s.vtt" } },
      { Type: "file", FileID: "f2", Name: "notes.zip", Size: 2048 },
    ]
    const { handles, values } = renderInEditor(<TasksView />, { variants: [{ tasks: [theory(content)] }] })
    await waitFor(() => expect(inserts()).toHaveLength(2))
    expect(values().Variants[0].Tasks[0].Content.map(contentToDTO)).toEqual([content[0], { Type: "file", FileID: "f2", Name: "notes.zip" }])
    expect(handles.form.formState.isDirty).toBe(false)
    expect(insert("file")).toHaveTextContent(formatBytes(2048))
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
    api.upload.mockReset()
    api.upload.mockResolvedValue({ FileID: "f1", Name: "arp.png", Size: 1 })
    const { values } = renderInEditor(<TasksView />, { variants: [{ tasks: [theory([])] }] })
    await screen.findByRole("button", { name: "ed.b.insert.add" })
    open(/ed\.b\.block\.image/)
    pick(new File(["<svg/>"], "a.svg", { type: "image/svg+xml" }))
    expect(screen.getByRole("alert")).toHaveTextContent("ed.b.block.imageType")
    expect(api.upload).not.toHaveBeenCalled()
    pick(new File(["png"], "arp.png", { type: "image/png" }))
    await waitFor(() => expect(values().Variants[0].Tasks[0].Content[0]).toMatchObject({ FileID: "f1", Name: "arp.png" }))
    await waitFor(() => expect(document.querySelector("img[src$='/api/exercises/files/f1/inline']")).not.toBeNull())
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
