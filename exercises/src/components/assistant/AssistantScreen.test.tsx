import { beforeEach, describe, expect, it, vi } from "vitest"
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { createMockSource } from "@/api/assistant/mockSource"
import type { AssistantEvent, AssistantSource } from "@/api/assistant/types"
import { ApiError } from "@/api/client"
import { catalogError } from "@/i18n/apiError"

const nav = vi.hoisted(() => ({ search: "", replace: vi.fn() }))
const access = vi.hoisted(() => ({ use: true as boolean | null }))
const service = vi.hoisted(() => ({ source: null as AssistantSource | null }))

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: nav.replace }),
  useSearchParams: () => new URLSearchParams(nav.search),
}))
vi.mock("@/i18n/t", () => ({ t: (key: string) => key }))
vi.mock("@/lib/useBrainUse", () => ({ useBrainUse: () => access.use }))
vi.mock("@/components/ui/toastApiError", () => ({ toastApiError: vi.fn() }))
vi.mock("@/api/assistant/httpSource", () => ({ createHttpSource: () => service.source }))

vi.mock("@/components/shell/NoAccessScreen", () => ({ NoAccessScreen: ({ title }: { title: string }) => <p>{title}</p> }))

import { AssistantScreen } from "./AssistantScreen"

/** The scripted source at a speed that finishes within a test, standing in for the service. */
function fastSource(): AssistantSource {
  const source = createMockSource("auto", 2000)
  return { ...source, open: vi.fn(source.open), send: vi.fn(source.send), start: vi.fn(source.start), save: vi.fn(source.save) }
}

describe("AssistantScreen", () => {
  beforeEach(() => { access.use = true; nav.search = ""; nav.replace.mockReset(); service.source = fastSource() })

  it("uses the service by default and says nothing about demo data", async () => {
    render(<AssistantScreen />)
    expect(await screen.findByText("exercises.assistant.lead")).toBeInTheDocument()
    expect(screen.queryByText("exercises.assistant.demo.notice")).toBeNull()
    expect(screen.queryByRole("radiogroup", { name: "exercises.assistant.demo" })).toBeNull()
  })

  it("stays closed to a person without the right to use it", () => {
    access.use = false
    render(<AssistantScreen />)
    expect(screen.getByText("exercises.assistant.noAccess")).toBeInTheDocument()
    expect(screen.queryByRole("textbox")).toBeNull()
  })

  it("marks the scripted session as demo data", async () => {
    nav.search = "demo=fail"
    render(<AssistantScreen />)
    expect(await screen.findByText("exercises.assistant.demo.notice")).toBeInTheDocument()
    expect(screen.getByRole("radio", { name: "exercises.assistant.demo.fail" })).toBeChecked()
    for (const name of ["static", "auto", "live", "trivial"]) expect(screen.getByRole("radio", { name: `exercises.assistant.demo.${name}` })).not.toBeChecked()
  })

  it("opens one session for several files chosen at once", async () => {
    const attach = vi.fn(async () => {})
    service.source = { ...fastSource(), attach }
    const { container } = render(<AssistantScreen />)
    const files = [new File(["a"], "a.mp4"), new File(["b"], "b.txt")]
    fireEvent.change(container.querySelector("input[type=file]")!, { target: { files } })
    await waitFor(() => expect(attach).toHaveBeenCalledTimes(2))
    expect(service.source!.open).toHaveBeenCalledTimes(1)
    expect(new Set(attach.mock.calls.map((call) => (call as unknown[])[0])).size).toBe(1)
  })

  it("opens a session with the first message and puts it in the address", async () => {
    render(<AssistantScreen />)
    const field = screen.getByRole("textbox", { name: "exercises.assistant.field" })
    fireEvent.change(field, { target: { value: "a notes app" } })
    fireEvent.keyDown(field, { key: "Enter" })
    await waitFor(() => expect(service.source!.send).toHaveBeenCalled())
    expect(service.source!.open).toHaveBeenCalledWith()
    const id = (service.source!.send as ReturnType<typeof vi.fn>).mock.calls[0][0]
    expect(nav.replace).toHaveBeenCalledWith(`/cyber-brain/?session=${id}`)
  })

  it("shows the conversation of the session in the address and the work once it is described", async () => {
    const id = await service.source!.open()
    await service.source!.send(id, "first")
    await service.source!.send(id, "second")
    nav.search = `session=${id}`
    render(<AssistantScreen />)
    expect(await screen.findByText("first")).toBeInTheDocument()
    const start = await screen.findByRole("button", { name: "exercises.assistant.start" }, { timeout: 3000 })
    fireEvent.click(start)
    await waitFor(() => expect(service.source!.start).toHaveBeenCalledWith(id))
    const save = await screen.findByRole("button", { name: "exercises.assistant.save" }, { timeout: 4000 })
    fireEvent.click(save)
    expect(await screen.findByRole("link", { name: "exercises.assistant.saved.open" }, { timeout: 3000 })).toBeInTheDocument()
  })

  /** A session with a finished module, the save replaced; emit sends the page an event after all of the session's. */
  async function toSave(save: AssistantSource["save"], saveRunning: AssistantSource["saveRunning"] = async () => false, pressed = true) {
    const source = fastSource()
    let emit: (event: Record<string, unknown>) => void = () => {}
    let last = 0
    service.source = {
      ...source, save: vi.fn(save), saveRunning: vi.fn(saveRunning),
      subscribe: (id, after, onEvent, onDrop) => {
        emit = (event) => act(() => onEvent({ ...event, seq: last + 100 } as AssistantEvent))
        return source.subscribe(id, after, (event) => { last = event.seq; onEvent(event) }, onDrop)
      },
    }
    const id = await source.open()
    await source.send(id, "first")
    await source.send(id, "second")
    nav.search = `session=${id}`
    render(<AssistantScreen />)
    fireEvent.click(await screen.findByRole("button", { name: "exercises.assistant.start" }, { timeout: 3000 }))
    const button = await screen.findByRole("button", { name: pressed ? "exercises.assistant.save" : /exercises\.assistant\.(save|saving)$/ }, { timeout: 4000 })
    return { button, emit: (event: Record<string, unknown>) => emit(event) }
  }

  const reason = catalogError(new ApiError(409, null, undefined, undefined, 20102))!

  const saveButton = () => screen.getByRole("button", { name: /exercises\.assistant\.(save|saving)$/ })

  it("says why a refused save failed once, by the button, until the next try", async () => {
    let refuse = true
    const { button } = await toSave(async () => { if (refuse) throw new ApiError(409, null, undefined, undefined, 20102) })
    fireEvent.click(button)
    await waitFor(() => expect(screen.getAllByText(reason)).toHaveLength(1))
    expect(screen.getByRole("alert")).toHaveTextContent("exercises.assistant.saveFailed")
    expect(saveButton()).toBeEnabled()
    refuse = false
    fireEvent.click(saveButton())
    await waitFor(() => expect(screen.queryByText(reason)).toBeNull())
  })

  it("keeps the button busy while the import goes on, and takes no second press", async () => {
    const { button, emit } = await toSave(async () => {})
    fireEvent.click(button)
    await waitFor(() => expect(service.source!.save).toHaveBeenCalled())
    await act(async () => {})
    expect(saveButton()).toBeDisabled()
    expect(saveButton()).toHaveTextContent("exercises.assistant.saving")
    fireEvent.click(saveButton())
    expect(service.source!.save).toHaveBeenCalledTimes(1)
    emit({ type: "saved", exerciseId: "00000000-0000-4000-8000-000000000001" })
    expect(await screen.findByRole("link", { name: "exercises.assistant.saved.open" })).toBeInTheDocument()
  })

  it("frees the button and says why when the import fails", async () => {
    const { button, emit } = await toSave(async () => {})
    fireEvent.click(button)
    await waitFor(() => expect(service.source!.save).toHaveBeenCalled())
    emit({ type: "save_failed", code: "20102" })
    await waitFor(() => expect(screen.getAllByText(reason)).toHaveLength(1))
    expect(saveButton()).toBeEnabled()
    fireEvent.click(saveButton())
    await waitFor(() => expect(screen.queryByText(reason)).toBeNull())
    expect(saveButton()).toBeDisabled()
  })

  it("shows a save that still runs when the page is opened again", async () => {
    let running = true
    const { emit } = await toSave(async () => {}, async () => running, false)
    await waitFor(() => expect(saveButton()).toBeDisabled())
    expect(saveButton()).toHaveTextContent("exercises.assistant.saving")
    running = false
    emit({ type: "save_failed", code: "20102" })
    await waitFor(() => expect(screen.getAllByText(reason)).toHaveLength(1))
    expect(saveButton()).toBeEnabled()
    expect(service.source!.saveRunning).toHaveBeenCalledTimes(2)
  })

  it("keeps the button busy over a failure from a try before the one that runs", async () => {
    const { emit } = await toSave(async () => {}, async () => true, false)
    emit({ type: "save_failed", code: "20102" })
    await waitFor(() => expect(service.source!.saveRunning).toHaveBeenCalledTimes(2))
    expect(saveButton()).toBeDisabled()
    expect(screen.queryByText(reason)).toBeNull()
  })

  it("puts the pane beside the conversation away and brings it back", async () => {
    const id = await service.source!.open()
    await service.source!.send(id, "first")
    await service.source!.send(id, "second")
    nav.search = `session=${id}`
    render(<AssistantScreen />)
    await screen.findByRole("button", { name: "exercises.assistant.start" }, { timeout: 3000 })
    const toggle = screen.getByRole("button", { name: "exercises.assistant.work" })
    expect(toggle).toHaveAttribute("aria-pressed", "true")
    fireEvent.click(toggle)
    expect(screen.queryByRole("complementary")).toBeNull()
    fireEvent.click(toggle)
    expect(screen.getByRole("complementary", { name: "exercises.assistant.work" })).toBeInTheDocument()
  })

  it("asks before sending an existing task's sources, then opens a session seeded with it", async () => {
    nav.search = "from=ex-1&version=v-2"
    render(<AssistantScreen />)
    expect(screen.getByText("exercises.assistant.seed.text")).toBeInTheDocument()
    expect(screen.queryByRole("textbox")).toBeNull()
    expect(service.source!.open).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole("button", { name: "exercises.assistant.seed.start" }))
    await waitFor(() => expect(service.source!.open).toHaveBeenCalledWith({ exerciseId: "ex-1", versionId: "v-2" }))
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith(expect.stringMatching(/^\/cyber-brain\/\?session=/)))
  })

  it.each([404, 410])("leaves only the middle button when the session is not found (%i)", async (status) => {
    service.source = { ...fastSource(), subscribe: (_id, _after, _onEvent, onError) => { onError(new ApiError(status, "gone")); return () => {} } }
    nav.search = "session=old"
    render(<AssistantScreen />)
    expect(await screen.findByText("exercises.assistant.closed")).toBeInTheDocument()
    expect(screen.queryByText(/^exercises\.assistant\.status\./)).toBeNull()
    expect(screen.getAllByRole("button", { name: "exercises.assistant.new" })).toHaveLength(1)
  })

  it("leaves only the middle button for a closed session with nothing in it", async () => {
    service.source = { ...fastSource(), subscribe: (_id, _after, onEvent) => { onEvent({ type: "status", status: "closed", seq: 1 } as AssistantEvent); return () => {} } }
    nav.search = "session=old"
    render(<AssistantScreen />)
    expect(await screen.findByText("exercises.assistant.closed")).toBeInTheDocument()
    expect(screen.queryByText(/^exercises\.assistant\.status\./)).toBeNull()
    expect(screen.queryByRole("textbox")).toBeNull()
    expect(screen.getAllByRole("button", { name: "exercises.assistant.new" })).toHaveLength(1)
  })

  it("asks before deleting a conversation to start a new task", async () => {
    const id = await service.source!.open()
    await service.source!.send(id, "first")
    nav.search = `session=${id}`
    render(<AssistantScreen />)
    await screen.findByText("first")
    fireEvent.click(screen.getByRole("button", { name: "exercises.assistant.new" }))
    expect(await screen.findByText("exercises.assistant.new.title")).toBeInTheDocument()
    expect(nav.replace).not.toHaveBeenCalled()
  })
})
