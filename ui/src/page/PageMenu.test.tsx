import { fireEvent, render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { PageMenu } from "./PageMenu"

describe("the rest of a page's actions", () => {
  it("opens from «⋯» and runs the chosen one", () => {
    const onSelect = vi.fn()
    render(<PageMenu label="More" items={[{ key: "export", label: "Export", onSelect }]} />)
    fireEvent.keyDown(screen.getByRole("button", { name: "More" }), { key: "Enter" })
    fireEvent.click(screen.getByRole("menuitem", { name: "Export" }))
    expect(onSelect).toHaveBeenCalledTimes(1)
  })

  it("is not there without items", () => {
    render(<PageMenu label="More" items={[]} />)
    expect(screen.queryByRole("button")).toBeNull()
  })
})
