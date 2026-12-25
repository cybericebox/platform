import { describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"

vi.mock("@/i18n/t", () => ({ t: (key: string) => key }))

import { IconPicker } from "./IconPicker"

describe("IconPicker", () => {
  it("shows the icons in groups, marks the chosen one, narrows by name and reports the choice", () => {
    const onChange = vi.fn()
    render(<IconPicker value="host" onChange={onChange} disabled={false} ariaLabel="icon" />)
    fireEvent.click(screen.getByRole("button", { name: "icon" }))
    expect(screen.getAllByRole("radio")).toHaveLength(27)
    expect(screen.getByRole("radio", { name: "admin.exTopo.icon.host" })).toBeChecked()
    expect(screen.getByRole("group", { name: "admin.exTopo.iconGroup.security" })).toBeInTheDocument()
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "data" } })
    expect(screen.getAllByRole("radio")).toHaveLength(1)
    fireEvent.click(screen.getByRole("radio", { name: "admin.exTopo.icon.database" }))
    expect(onChange).toHaveBeenCalledWith("database")
  })

  it("says when nothing is found", () => {
    render(<IconPicker value="host" onChange={() => {}} disabled={false} ariaLabel="icon" />)
    fireEvent.click(screen.getByRole("button", { name: "icon" }))
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "zzz" } })
    expect(screen.getByText("admin.exTopo.icon.none")).toBeInTheDocument()
  })
})
