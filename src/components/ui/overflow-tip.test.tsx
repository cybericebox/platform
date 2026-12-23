// @vitest-environment jsdom
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { OverflowTipLayer } from "./overflow-tip"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const EMAIL = "very.long.address.of.a.participant@example.test"
let root: Root

// jsdom lays nothing out: the sizes an ellipsis is detected from are set by hand
function sized(element: Element, scrollWidth: number, clientWidth: number) {
  Object.defineProperties(element, {
    scrollWidth: { value: scrollWidth, configurable: true },
    clientWidth: { value: clientWidth, configurable: true },
  })
}
const byId = (id: string) => document.getElementById(id)!
const bubble = () => document.querySelector(".ib-tip__bubble")
const pointer = (element: Element, pointerType = "mouse") =>
  element.dispatchEvent(Object.assign(new MouseEvent("pointerover", { bubbles: true }), { pointerType }))
const wait = (ms: number) => act(async () => { vi.advanceTimersByTime(ms) })

describe("OverflowTipLayer", () => {
  beforeEach(async () => {
    vi.useFakeTimers()
    root = createRoot(document.body.appendChild(document.createElement("div")))
    await act(async () => {
      root.render(<>
        <p id="cut" data-overflow-tip={EMAIL}>{EMAIL}</p>
        <p id="fits" data-overflow-tip="short">short</p>
        <a id="link" href="#x"><span id="inner" data-overflow-tip={EMAIL}>{EMAIL}</span></a>
        <p id="other">other</p>
        <span id="hint" data-own-tip="3 attempts">3</span>
        <dialog open><p id="modal" data-overflow-tip={EMAIL}>{EMAIL}</p></dialog>
        <div id="menu" tabIndex={-1}><span id="label" data-overflow-tip={EMAIL}>{EMAIL}</span></div>
        <OverflowTipLayer />
      </>)
    })
    sized(byId("cut"), 300, 100)
    sized(byId("fits"), 40, 100)
    sized(byId("inner"), 300, 100)
    sized(byId("label"), 300, 100)
    sized(byId("modal"), 300, 100)
  })
  afterEach(() => {
    act(() => root.unmount())
    document.body.replaceChildren()
    vi.useRealTimers()
  })

  it("shows the whole text of a cut element after the hover delay", async () => {
    pointer(byId("cut"))
    await wait(299)
    expect(bubble()).toBeNull()
    await wait(1)
    expect(bubble()!.textContent).toBe(EMAIL)
  })

  it("stays quiet while the text fits, and on a touch", async () => {
    pointer(byId("fits"))
    await wait(500)
    expect(bubble()).toBeNull()
    pointer(byId("cut"), "touch")
    await wait(500)
    expect(bubble()).toBeNull()
  })

  it("shows a hint of its own also while the text fits", async () => {
    pointer(byId("hint"))
    await wait(300)
    expect(bubble()!.textContent).toBe("3 attempts")
  })

  it("puts the bubble into the dialog that holds the text", async () => {
    pointer(byId("modal"))
    await wait(300)
    expect(document.querySelector("dialog")!.contains(bubble())).toBe(true)
  })

  it("stays while the pointer is on the bubble and closes away from both", async () => {
    pointer(byId("cut"))
    await wait(300)
    pointer(byId("other"))
    await wait(50)
    pointer(bubble()!)
    await wait(500)
    expect(bubble()).not.toBeNull()
    pointer(byId("other"))
    await wait(100)
    expect(bubble()).toBeNull()
  })

  it("stays quiet when a focused container only holds a cut text", async () => {
    const menu = byId("menu")
    const matches = menu.matches.bind(menu)
    menu.matches = ((selector: string) => selector === ":focus-visible" || matches(selector)) as typeof menu.matches
    await act(async () => { menu.focus() })
    expect(bubble()).toBeNull()
  })

  it("opens on keyboard focus of the control around the text and closes on Esc", async () => {
    const link = byId("link")
    const matches = link.matches.bind(link)
    link.matches = ((selector: string) => selector === ":focus-visible" || matches(selector)) as typeof link.matches
    await act(async () => { link.focus() })
    expect(bubble()!.textContent).toBe(EMAIL)
    await act(async () => { link.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })) })
    expect(bubble()).toBeNull()
  })
})
