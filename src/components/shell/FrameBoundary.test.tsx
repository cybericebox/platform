import { render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

import { FrameBoundary } from "./FrameBoundary"

function Broken(): never {
  throw new Error("frame")
}

describe("FrameBoundary", () => {
  it("shows the frame while it works and the fallback when it throws", () => {
    const { rerender } = render(<FrameBoundary fallback={<p>plain bar</p>}><p>frame</p></FrameBoundary>)
    expect(screen.getByText("frame")).toBeInTheDocument()
    vi.spyOn(console, "error").mockImplementation(() => {})
    rerender(<FrameBoundary fallback={<p>plain bar</p>}><Broken /></FrameBoundary>)
    expect(screen.getByText("plain bar")).toBeInTheDocument()
    vi.restoreAllMocks()
  })
})
