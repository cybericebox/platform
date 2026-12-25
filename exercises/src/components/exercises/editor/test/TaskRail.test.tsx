import { fireEvent, render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

vi.mock("@/i18n/t", () => ({ t: (key: string) => key }))

import { TaskRail, type RailTask } from "./TaskRail"

const tasks: RailTask[] = [
  { id: "a", name: "First", kind: "flag", solved: true, waitsFor: [] },
  { id: "b", name: "Second", kind: "flag", solved: false, waitsFor: [] },
  { id: "c", name: "Third", kind: "flag", solved: false, waitsFor: [2] },
]

describe("TaskRail compact", () => {
  it("shows marks and numbers only, each task still named for a reader", () => {
    const onSelect = vi.fn()
    render(<TaskRail tasks={tasks} selectedId="b" onSelect={onSelect} compact onCompact={vi.fn()} />)
    const [first, second, third] = ["First", "Second", "Third"].map((name) => screen.getByRole("button", { name }))
    expect([first, second, third].map((node) => node.getAttribute("data-state"))).toEqual(["solved", "current", "locked"])
    expect(second).toHaveTextContent("2")
    expect(second).toHaveAttribute("aria-current", "true")
    expect(screen.queryByText("First")).not.toBeInTheDocument()
    fireEvent.click(third)
    expect(onSelect).toHaveBeenCalledWith("c")
  })

  it("folds and unfolds by its own button", () => {
    const onCompact = vi.fn()
    const view = render(<TaskRail tasks={tasks} selectedId="b" onSelect={vi.fn()} compact onCompact={onCompact} />)
    fireEvent.click(screen.getByRole("button", { name: "ed.d.rail.expand" }))
    expect(onCompact).toHaveBeenLastCalledWith(false)
    view.rerender(<TaskRail tasks={tasks} selectedId="b" onSelect={vi.fn()} onCompact={onCompact} />)
    fireEvent.click(screen.getByRole("button", { name: "ed.d.rail.collapse" }))
    expect(onCompact).toHaveBeenLastCalledWith(true)
    expect(screen.getByText("First")).toBeInTheDocument()
  })
})
