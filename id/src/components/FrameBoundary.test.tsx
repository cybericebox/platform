// @vitest-environment jsdom
import { act } from "react"
import { createRoot } from "react-dom/client"
import { describe, expect, it, vi } from "vitest"

import { FrameBoundary } from "./FrameBoundary"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function Broken(): never {
  throw new Error("frame")
}

describe("FrameBoundary", () => {
  it("shows the frame while it works and the fallback when it throws", () => {
    const host = document.body.appendChild(document.createElement("div"))
    const root = createRoot(host, { onCaughtError: vi.fn() })
    act(() => root.render(<FrameBoundary fallback={<p>plain bar</p>}><p>frame</p></FrameBoundary>))
    expect(host.textContent).toBe("frame")
    act(() => root.render(<FrameBoundary fallback={<p>plain bar</p>}><Broken /></FrameBoundary>))
    expect(host.textContent).toBe("plain bar")
    act(() => root.unmount())
    host.remove()
  })
})
