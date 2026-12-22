import { describe, expect, it, vi } from "vitest"
import { fireEvent, screen } from "@testing-library/react"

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

    fireEvent.pointerDown(screen.getByRole("button", { name: "ed.b.block.add" }), { button: 0, ctrlKey: false })
    fireEvent.click(screen.getByRole("menuitem", { name: "ed.b.block.embed" }))
    fireEvent.change(screen.getByLabelText("ed.b.block.link"), { target: { value: "https://youtu.be/dQw4w9WgXcQ" } })
    expect(values().Variants.map((variant) => variant.Tasks[1].Content.map((block) => block.Url))).toEqual([["https://youtu.be/dQw4w9WgXcQ"], ["https://youtu.be/dQw4w9WgXcQ"]])
    expect(screen.queryByText("ed.b.val.videoLink")).toBeNull()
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
