import { fireEvent, render, screen } from "@testing-library/react"
import type { ComponentProps } from "react"
import { describe, expect, it, vi } from "vitest"

vi.mock("./ConsolePanel", () => ({
  ConsolePanel: ({ device, access, port, full, onFull, onClose, className }: { device: string; access: string; port: number; full: boolean; onFull?: () => void; onClose: () => void; className: string }) =>
    <div data-testid="window" data-access={access} data-port={port} data-full={String(full)} className={className}>{device}
      {onFull && <button type="button" onClick={onFull}>full {device}</button>}<button type="button" onClick={onClose}>close {device}</button></div>,
}))

import { WindowGrid } from "./WindowGrid"
import type { LabAccess } from "./windows"

const windows: LabAccess[] = [
  { id: "terminal:a:0", device: "a", kind: "terminal", port: 0, ready: true },
  { id: "http:b:80", device: "b", kind: "http", port: 80, ready: true },
  { id: "vnc:c:0", device: "c", kind: "vnc", port: 0, ready: true },
]
const props = (over: Partial<ComponentProps<typeof WindowGrid>> = {}): ComponentProps<typeof WindowGrid> =>
  ({ deployId: "d1", windows, layout: "cols", full: null, onFull: vi.fn(), onClose: vi.fn(), support: () => ({ allowed: true, reason: "" }), ...over })
const all = () => screen.getAllByTestId("window")

describe("WindowGrid", () => {
  it("passes each window its way in, and closes it by id", () => {
    const given = props()
    render(<WindowGrid {...given} />)
    expect(all().map((node) => [node.getAttribute("data-access"), node.getAttribute("data-port")])).toEqual([["terminal", "0"], ["http", "80"], ["vnc", "0"]])
    fireEvent.click(screen.getByRole("button", { name: "close b" }))
    expect(given.onClose).toHaveBeenCalledWith("http:b:80")
  })

  it("keeps the same windows in the same order when the layout changes, so none is loaded again", () => {
    const view = render(<WindowGrid {...props()} />)
    const before = all()
    for (const layout of ["rows", "main", "grid"] as const) {
      view.rerender(<WindowGrid {...props({ layout })} />)
      expect(all()).toEqual(before)
      all().forEach((node, index) => expect(node).toBe(before[index]))
    }
  })

  it("lets one window cover the laboratory and go back", () => {
    const given = props()
    const view = render(<WindowGrid {...given} />)
    fireEvent.click(screen.getByRole("button", { name: "full b" }))
    expect(given.onFull).toHaveBeenLastCalledWith("http:b:80")
    view.rerender(<WindowGrid {...given} full="http:b:80" />)
    expect(all()[1]).toHaveClass("absolute", "inset-0")
    expect(all()[0]).not.toHaveClass("absolute")
    fireEvent.click(screen.getByRole("button", { name: "full b" }))
    expect(given.onFull).toHaveBeenLastCalledWith(null)
  })

  it("shows one window on a narrow screen, the others staying loaded", () => {
    render(<WindowGrid {...props({ only: "http:b:80" })} />)
    expect(all()).toHaveLength(3)
    expect(all()[1]).not.toHaveClass("hidden")
    expect(all()[0]).toHaveClass("hidden")
    expect(all()[2]).toHaveClass("hidden")
    expect(screen.queryByRole("button", { name: /^full/ })).not.toBeInTheDocument()
  })
})
