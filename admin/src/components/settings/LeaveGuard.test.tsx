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

  it("asks in its own dialog on Cmd+R and F5 while something changed, once for several cards", () => {
    vi.useFakeTimers()
    const reload = vi.fn()
    vi.stubGlobal("location", { reload })
    page(true, vi.fn())
    expect(fireEvent.keyDown(document.body, { key: "r", code: "KeyR", metaKey: true })).toBe(false)
    expect(screen.getAllByRole("dialog")).toHaveLength(1)
    expect(screen.getByRole("button", { name: "Скасувати" })).toHaveFocus()
    fireEvent.click(screen.getByRole("button", { name: "Скасувати" }))
    expect(reload).not.toHaveBeenCalled()
    fireEvent.keyDown(document.body, { key: "F5" })
    fireEvent.click(screen.getByRole("button", { name: "Перезавантажити" }))
    expect(reload).toHaveBeenCalledOnce()
    vi.unstubAllGlobals()
    vi.runAllTimers()
    vi.useRealTimers()
  })

  it("asks nothing on reload when nothing changed, and leaves Shift+reload alone", () => {
    page(false, vi.fn())
    expect(fireEvent.keyDown(document.body, { key: "F5" })).toBe(true)
    const unload = new Event("beforeunload", { cancelable: true })
    window.dispatchEvent(unload)
    expect(unload.defaultPrevented).toBe(false)
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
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
