import { describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"
import { LeaveGuard } from "./LeaveGuard"

const page = (dirty: boolean, follow: () => void) => render(<>
  <a href="/users" onClick={(event) => { event.preventDefault(); follow() }}>Users</a>
  <LeaveGuard dirty={dirty} />
  <LeaveGuard dirty={dirty} />
</>)

describe("LeaveGuard", () => {
  it("lets a link through when nothing changed", () => {
    const follow = vi.fn()
    page(false, follow)
    fireEvent.click(screen.getByRole("link", { name: "Users" }))
    expect(follow).toHaveBeenCalledOnce()
  })

  it("asks once before unsaved changes are lost, and follows the link on confirm", () => {
    const follow = vi.fn()
    page(true, follow)
    fireEvent.click(screen.getByRole("link", { name: "Users" }))
    expect(screen.getAllByRole("dialog")).toHaveLength(1)
    expect(follow).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole("button", { name: "Залишити" }))
    expect(follow).toHaveBeenCalledOnce()
  })

  it("stays on the page on cancel and asks the browser on reload", () => {
    const follow = vi.fn()
    page(true, follow)
    fireEvent.click(screen.getByRole("link", { name: "Users" }))
    fireEvent.click(screen.getByRole("button", { name: "Скасувати" }))
    expect(follow).not.toHaveBeenCalled()
    const unload = new Event("beforeunload", { cancelable: true })
    window.dispatchEvent(unload)
    expect(unload.defaultPrevented).toBe(true)
  })
})
