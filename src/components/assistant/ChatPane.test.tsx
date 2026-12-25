import { describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"
import type { ComponentProps } from "react"
import { ATTACH_LIMIT_BYTES, ATTACH_LIMIT_FILES, ChatPane, MESSAGE_LIMIT } from "./ChatPane"

vi.mock("@/i18n/t", () => ({ t: (key: string, vars?: Record<string, unknown>) => vars ? `${key} ${JSON.stringify(vars)}` : key }))

type Props = ComponentProps<typeof ChatPane>

function setup(over: Partial<Props> = {}) {
  const props: Props = {
    messages: [], attachments: [], attaching: false, ideas: { items: [], error: null }, onRetryIdeas: vi.fn(),
    busy: false, canSend: true, closed: false, onSend: vi.fn(), onStop: vi.fn(), onAttach: vi.fn(), onDetach: vi.fn(), ...over,
  }
  const view = render(<ChatPane {...props} />)
  const field = screen.getByRole("textbox", { name: "exercises.assistant.field" })
  return { props, field, ...view }
}

const file = (name: string, size: number) => {
  const item = new File(["x"], name)
  Object.defineProperty(item, "size", { value: size })
  return item
}

describe("ChatPane", () => {
  it("names what is awaited while the ideas load, and the field works at once", () => {
    const { field, props } = setup({ ideas: { items: null, error: null } })
    expect(screen.getByRole("heading", { name: "exercises.assistant.ideas.title" })).toBeInTheDocument()
    expect(screen.getAllByText("exercises.assistant.ideas.loading")).not.toHaveLength(0)
    fireEvent.change(field, { target: { value: "A web task" } })
    fireEvent.keyDown(field, { key: "Enter" })
    expect(props.onSend).toHaveBeenCalledWith("A web task")
  })

  it("shows no field when the module could not be opened", () => {
    render(<ChatPane messages={[]} failure="boom" silent attachments={[]} attaching={false} ideas={{ items: [], error: null }} onRetryIdeas={vi.fn()} busy={false} canSend closed={false} onSend={vi.fn()} onStop={vi.fn()} onAttach={vi.fn()} onDetach={vi.fn()} />)
    expect(screen.queryByRole("textbox")).toBeNull()
    expect(screen.getByRole("alert")).toBeInTheDocument()
  })

  it("sends on Enter, keeps a new line on Shift+Enter and clears the field", () => {
    const { props, field } = setup()
    fireEvent.change(field, { target: { value: "  make a task  " } })
    fireEvent.keyDown(field, { key: "Enter", shiftKey: true })
    expect(props.onSend).not.toHaveBeenCalled()
    fireEvent.keyDown(field, { key: "Enter" })
    expect(props.onSend).toHaveBeenCalledWith("make a task")
    expect(field).toHaveValue("")
  })

  it("does not send an empty message or one that is too long, and says why next to the field", () => {
    const { props, field } = setup()
    fireEvent.keyDown(field, { key: "Enter" })
    fireEvent.change(field, { target: { value: "x".repeat(MESSAGE_LIMIT + 1) } })
    fireEvent.keyDown(field, { key: "Enter" })
    expect(props.onSend).not.toHaveBeenCalled()
    expect(field).toHaveAttribute("aria-invalid", "true")
    expect(document.getElementById(field.getAttribute("aria-describedby")!)).toHaveTextContent("exercises.assistant.tooLong")
  })

  it("offers to stop while the assistant replies, and takes no message meanwhile", () => {
    const { props, field } = setup({ busy: true, canSend: false, messages: [{ id: "u1", role: "user", text: "hi", writing: false }] })
    fireEvent.change(field, { target: { value: "more" } })
    fireEvent.keyDown(field, { key: "Enter" })
    expect(props.onSend).not.toHaveBeenCalled()
    expect(screen.queryByRole("button", { name: "exercises.assistant.send" })).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "exercises.assistant.stopReply" }))
    expect(props.onStop).toHaveBeenCalledOnce()
    expect(screen.getByRole("status")).toBeInTheDocument()
  })

  it("shows that a module is being opened, or why it was not, instead of the ideas", () => {
    const ideas = { items: [{ id: "i1", title: "Notes", text: "A notes app", kind: "web" }], error: null }
    const { unmount } = setup({ ideas, opening: true, canSend: false })
    expect(screen.getAllByText("exercises.assistant.seed.loading")).not.toHaveLength(0)
    expect(screen.queryByRole("button", { name: /Notes/ })).toBeNull()
    unmount()
    setup({ ideas, opening: true, failure: "the task archive could not be read" })
    expect(screen.getByRole("alert")).toHaveTextContent("exercises.assistant.failure.source")
    expect(screen.queryByRole("button", { name: /Notes/ })).toBeNull()
  })

  it("puts an idea into the field instead of sending it", () => {
    const { props, field } = setup({ ideas: { items: [{ id: "i1", title: "Notes", text: "A notes app", kind: "web" }], error: null } })
    fireEvent.click(screen.getByRole("button", { name: /Notes/ }))
    expect(field).toHaveValue("A notes app")
    expect(props.onSend).not.toHaveBeenCalled()
  })

  it("uploads files within the limits and names the one that is too big", () => {
    const { props, container } = setup()
    const input = container.querySelector("input[type=file]") as HTMLInputElement
    fireEvent.change(input, { target: { files: [file("ok.txt", 10), file("huge.bin", ATTACH_LIMIT_BYTES + 1)] } })
    expect(props.onAttach).toHaveBeenCalledOnce()
    expect((props.onAttach as ReturnType<typeof vi.fn>).mock.calls[0][0].name).toBe("ok.txt")
    expect(screen.getByRole("alert")).toHaveTextContent("huge.bin")
  })

  it("stops at the file count limit", () => {
    const attachments = Array.from({ length: ATTACH_LIMIT_FILES }, (_, index) => ({ id: `f${index}`, name: `${index}.txt`, size: 1 }))
    const { props, container } = setup({ attachments })
    fireEvent.change(container.querySelector("input[type=file]") as HTMLInputElement, { target: { files: [file("one-more.txt", 1)] } })
    expect(props.onAttach).not.toHaveBeenCalled()
    expect(screen.getByRole("alert")).toHaveTextContent("exercises.assistant.attach.tooMany")
  })

  it("lists the attached files and removes one by its id", () => {
    const { props } = setup({ attachments: [{ id: "f1", name: "scheme.pdf", size: 10 }] })
    fireEvent.click(screen.getByRole("button", { name: /exercises\.assistant\.attach\.remove.*scheme\.pdf/ }))
    expect(props.onDetach).toHaveBeenCalledWith("f1")
  })

  it("always says that messages and files go to the AI service", () => {
    setup()
    expect(screen.getByText("exercises.assistant.notice")).toBeInTheDocument()
  })

  it("says that the description is ready when it came without words", () => {
    const messages = [{ id: "u1", role: "user" as const, text: "make it", writing: false }]
    setup({ specReady: true, messages })
    expect(screen.getByText("exercises.assistant.specReady")).toBeInTheDocument()
  })

  it.each([
    ["the assistant answered in words", { specReady: true, messages: [{ id: "a1", role: "assistant" as const, text: "done", writing: false }] }],
    ["the description is not ready", { messages: [{ id: "u1", role: "user" as const, text: "make it", writing: false }] }],
    ["the reply failed", { specReady: true, failure: "boom", messages: [{ id: "u1", role: "user" as const, text: "make it", writing: false }] }],
  ])("does not say so when %s", (_name, over) => {
    setup(over)
    expect(screen.queryByText("exercises.assistant.specReady")).not.toBeInTheDocument()
  })

  it("takes nothing once the session is closed", () => {
    const { field } = setup({ closed: true, canSend: false })
    expect(field).toBeDisabled()
    expect(screen.getByRole("button", { name: "exercises.assistant.attach" })).toBeDisabled()
  })
})
