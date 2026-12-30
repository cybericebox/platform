// @vitest-environment jsdom
import { act, useState } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, describe, expect, it, vi } from "vitest"

import { ConfirmDialog } from "./confirm-dialog"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function Opener() {
  const [open, setOpen] = useState(false)
  return <>
    <button type="button" id="opener" onClick={() => setOpen(true)}>Open</button>
    <ConfirmDialog open={open} onCancel={() => setOpen(false)} title="Delete?" confirmLabel="Delete" busyLabel="Deleting" onConfirm={() => {}} />
  </>
}

describe("ConfirmDialog", () => {
  afterEach(() => document.body.replaceChildren())

  // A destructive confirmation: a plain Enter must cancel, never confirm.
  it("starts a destructive confirmation on Cancel, so Enter cancels and Esc cancels", async () => {
    const confirm = vi.fn(), cancel = vi.fn()
    const root = createRoot(document.body.appendChild(document.createElement("div")))
    await act(async () => { root.render(<ConfirmDialog open tone="danger" onCancel={cancel} title="Delete?" confirmLabel="Delete" busyLabel="Deleting" onConfirm={confirm} />) })
    const focused = document.activeElement as HTMLButtonElement
    expect(focused.textContent).not.toContain("Delete")
    expect(focused.type).toBe("button")
    // Enter on a focused button presses that button (the browser's own behaviour, which jsdom does not play).
    await act(async () => { focused.click() })
    expect(cancel).toHaveBeenCalledOnce()
    // Without a field in the form there is no other way for Enter to send it.
    expect(document.querySelector("[role=dialog] form input, [role=dialog] form textarea")).toBeNull()
    await act(async () => { document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })) })
    expect(cancel).toHaveBeenCalledTimes(2)
    expect(confirm).not.toHaveBeenCalled()
    act(() => root.unmount())
  })

  it("returns the focus to what opened it after Esc", async () => {
    const root = createRoot(document.body.appendChild(document.createElement("div")))
    await act(async () => { root.render(<Opener />) })
    const opener = document.querySelector<HTMLButtonElement>("#opener")!
    await act(async () => { opener.focus(); opener.click() })
    expect(document.querySelector("[role=dialog]")!.contains(document.activeElement)).toBe(true)
    await act(async () => { document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })) })
    // Radix restores the focus a tick after the dialog is gone
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)) })
    expect(document.querySelector("[role=dialog]")).toBeNull()
    expect(document.activeElement).toBe(opener)
    act(() => root.unmount())
  })
})
