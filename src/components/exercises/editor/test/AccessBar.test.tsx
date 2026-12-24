import { fireEvent, render, screen } from "@testing-library/react"
import type { ComponentProps } from "react"
import { describe, expect, it, vi } from "vitest"

vi.mock("@/i18n/t", () => ({ t: (key: string, vars?: Record<string, unknown>) => vars ? `${key} ${JSON.stringify(vars)}` : key }))

import { AccessBar } from "./AccessBar"
import type { LabAccess } from "./windows"

const item = (device: string, extra: Partial<LabAccess> = {}): LabAccess => ({ id: `terminal:${device}:0`, device, kind: "terminal", port: 0, ready: true, ...extra })
const name = (device: string) => `ed.d.win.open {"kind":"ed.d.win.kind.terminal","device":"${device}"}`
const button = (device: string) => screen.getByRole("button", { name: name(device) })
const five = ["a", "b", "c", "d", "e"].map((device) => item(device))

function setup(over: Partial<ComponentProps<typeof AccessBar>> = {}) {
  const props = { items: five, open: new Set<string>(), taskShown: true, narrow: false, layouts: ["cols" as const], layout: "cols" as const, onLayout: vi.fn(), onToggle: vi.fn(), onTask: vi.fn(), ...over }
  render(<AccessBar {...props} />)
  return props
}

describe("AccessBar", () => {
  it("toggles a window by its button, pressed while it is open", () => {
    const props = setup({ open: new Set(["terminal:a:0"]) })
    expect(button("a")).toHaveAttribute("aria-pressed", "true")
    expect(button("b")).toHaveAttribute("aria-pressed", "false")
    fireEvent.click(button("a"))
    fireEvent.click(button("b"))
    expect(props.onToggle).toHaveBeenNthCalledWith(1, five[0])
    expect(props.onToggle).toHaveBeenNthCalledWith(2, five[1])
    fireEvent.click(screen.getByRole("button", { name: "ed.d.win.task" }))
    expect(props.onTask).toHaveBeenCalled()
  })

  it("keeps the task on screen while no window is open", () => {
    setup()
    expect(screen.getByRole("button", { name: "ed.d.win.task" })).toBeDisabled()
  })

  it("opens at most four windows; an open one can still be closed", () => {
    setup({ open: new Set(five.slice(0, 4).map((entry) => entry.id)) })
    expect(button("e")).toBeDisabled()
    expect(button("a")).toBeEnabled()
  })

  it("has no limit of four on a narrow screen, where the buttons switch between windows", () => {
    setup({ narrow: true, open: new Set(five.slice(0, 4).map((entry) => entry.id)) })
    expect(button("e")).toBeEnabled()
  })

  it("cannot open a device that is still starting", () => {
    setup({ items: [item("a", { ready: false })] })
    expect(button("a")).toBeDisabled()
  })

  it("names the port only when a device has several web pages", () => {
    const web = (device: string, port: number) => item(device, { id: `http:${device}:${port}`, kind: "http", port })
    setup({ items: [web("srv", 80), web("srv", 8080), web("one", 80)] })
    expect(screen.getByText("srv:8080")).toBeInTheDocument()
    expect(screen.getByText("one")).toBeInTheDocument()
  })

  it("offers the layouts where there is a choice and a wide screen", async () => {
    const props = setup({ layouts: ["rows", "cols"], layout: "rows" })
    fireEvent.keyDown(screen.getByRole("button", { name: "ed.d.win.layout" }), { key: "ArrowDown" })
    fireEvent.click(await screen.findByRole("menuitemradio", { name: "ed.d.win.layout.cols" }))
    expect(props.onLayout).toHaveBeenCalledWith("cols")
  })

  it.each([["one layout", { layouts: ["cols" as const] }], ["a narrow screen", { narrow: true, layouts: ["rows" as const, "cols" as const] }]])("has no layout menu with %s", (_name, over) => {
    setup(over)
    expect(screen.queryByRole("button", { name: "ed.d.win.layout" })).not.toBeInTheDocument()
  })
})
