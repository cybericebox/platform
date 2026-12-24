import { fireEvent, render, screen } from "@testing-library/react"
import { createRef } from "react"
import { describe, expect, it, vi } from "vitest"

import { SHARE_MAX, SHARE_MIN, SplitHandle } from "./SplitHandle"

function setup(share: number) {
  const onShare = vi.fn()
  const container = createRef<HTMLDivElement>()
  render(<div ref={container}><SplitHandle share={share} onShare={onShare} container={container} label="width" /></div>)
  vi.spyOn(container.current!, "getBoundingClientRect").mockReturnValue({ left: 100, width: 1000 } as DOMRect)
  return { onShare, line: screen.getByRole("separator", { name: "width" }) }
}

describe("SplitHandle", () => {
  it("moves with the arrow keys and names its value and limits", () => {
    const { onShare, line } = setup(40)
    expect(line).toHaveAttribute("aria-valuenow", "40")
    expect(line).toHaveAttribute("aria-valuemin", String(SHARE_MIN))
    expect(line).toHaveAttribute("aria-valuemax", String(SHARE_MAX))
    fireEvent.keyDown(line, { key: "ArrowLeft" })
    fireEvent.keyDown(line, { key: "ArrowRight" })
    fireEvent.keyDown(line, { key: "ArrowUp" })
    expect(onShare.mock.calls).toEqual([[35], [45]])
  })

  it.each([[SHARE_MIN, "ArrowLeft"], [SHARE_MAX, "ArrowRight"]])("does not pass the limit %i", (share, key) => {
    const { onShare, line } = setup(share)
    fireEvent.keyDown(line, { key })
    expect(onShare).toHaveBeenCalledWith(share)
  })

  it("follows the pointer only while it is held, within the limits", () => {
    const { onShare, line } = setup(40)
    fireEvent.pointerMove(line, { pointerId: 1, clientX: 600 })
    expect(onShare).not.toHaveBeenCalled()
    fireEvent.pointerDown(line, { pointerId: 1, clientX: 600 })
    for (const clientX of [600, 0, 2000]) fireEvent.pointerMove(line, { pointerId: 1, clientX })
    fireEvent.pointerUp(line, { pointerId: 1 })
    fireEvent.pointerMove(line, { pointerId: 1, clientX: 600 })
    expect(onShare.mock.calls).toEqual([[50], [SHARE_MIN], [SHARE_MAX]])
  })
})
