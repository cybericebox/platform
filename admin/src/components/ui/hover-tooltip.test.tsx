import { act, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { HoverTooltip } from "./hover-tooltip"

const hover = (element: Element) => { fireEvent.pointerEnter(element, { pointerType: "mouse" }); act(() => { vi.advanceTimersByTime(300) }) }
const leave = (element: Element) => { fireEvent.pointerLeave(element); act(() => { vi.advanceTimersByTime(200) }) }

describe("HoverTooltip", () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it("opens after 300 ms of hover, not before", () => {
    render(<HoverTooltip text="Explanation"><button type="button">Button</button></HoverTooltip>)
    const trigger = screen.getByRole("button", { name: "Button" })
    fireEvent.pointerEnter(trigger, { pointerType: "mouse" })
    act(() => { vi.advanceTimersByTime(299) })
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument()
    act(() => { vi.advanceTimersByTime(1) })
    expect(screen.getByRole("tooltip")).toHaveTextContent("Explanation")
  })

  it("never opens on a touch pointer", () => {
    render(<HoverTooltip text="Explanation"><button type="button">Button</button></HoverTooltip>)
    fireEvent.pointerEnter(screen.getByRole("button", { name: "Button" }), { pointerType: "touch" })
    act(() => { vi.advanceTimersByTime(1000) })
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument()
  })

  it("stays open while the pointer travels from the trigger onto the bubble (hoverable)", () => {
    render(<HoverTooltip text="Explanation"><button type="button">Button</button></HoverTooltip>)
    const trigger = screen.getByRole("button", { name: "Button" })
    hover(trigger)
    const bubble = screen.getByRole("tooltip")
    fireEvent.pointerLeave(trigger, { relatedTarget: bubble })
    act(() => { vi.advanceTimersByTime(60) })
    fireEvent.pointerEnter(bubble, { relatedTarget: trigger })
    act(() => { vi.advanceTimersByTime(500) })
    expect(screen.getByRole("tooltip")).toBeInTheDocument()
    leave(bubble)
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument()
  })

  it("closes on pointer leave even when its trigger keeps focus", () => {
    render(<HoverTooltip text="Explanation"><button type="button">Button</button></HoverTooltip>)
    const trigger = screen.getByRole("button", { name: "Button" })
    hover(trigger)
    expect(screen.getByRole("tooltip")).toBeInTheDocument()
    leave(trigger)
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument()
  })

  it("closes when the pointer moves outside after opening", () => {
    render(<HoverTooltip text="Explanation"><button type="button">Button</button></HoverTooltip>)
    hover(screen.getByRole("button", { name: "Button" }))
    fireEvent.pointerMove(document.body)
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument()
  })

  it("closes when the pointer leaves the browser window and when the browser loses focus", () => {
    render(<HoverTooltip text="Explanation"><button type="button">Button</button></HoverTooltip>)
    const trigger = screen.getByRole("button", { name: "Button" })
    hover(trigger)
    fireEvent.pointerOut(window, { relatedTarget: null })
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument()
    hover(trigger)
    fireEvent.blur(window)
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument()
  })

  it("Esc dismisses an open tooltip", () => {
    render(<HoverTooltip text="Explanation"><button type="button">Button</button></HoverTooltip>)
    hover(screen.getByRole("button", { name: "Button" }))
    fireEvent.keyDown(document, { key: "Escape" })
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument()
  })

  it("opens at once on keyboard focus for an icon label", () => {
    render(<HoverTooltip text="Explanation"><button type="button">Button</button></HoverTooltip>)
    fireEvent.focus(screen.getByRole("button", { name: "Button" }))
    expect(screen.getByRole("tooltip")).toBeInTheDocument()
  })

  it("places a long tooltip below when it would be clipped above", () => {
    const bounds = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      const height = this.getAttribute("role") === "tooltip" ? 300 : 20
      return { left: 100, right: 120, top: 80, bottom: 80 + height, width: 20, height,
        x: 100, y: 80, toJSON: () => ({}) } as DOMRect
    })
    try {
      render(<HoverTooltip text={"Long hint ".repeat(30)}><button type="button">Button</button></HoverTooltip>)
      hover(screen.getByRole("button", { name: "Button" }))
      expect(screen.getByRole("tooltip")).toHaveStyle({ top: "107px", transform: "translate(-50%, 0)" })
    } finally {
      bounds.mockRestore()
    }
  })

  it("opens a truncated hint only when the text overflows", () => {
    render(<HoverTooltip text="Full text" truncated><span>Full text</span></HoverTooltip>)
    const text = screen.getByText("Full text")
    hover(text)
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument()

    Object.defineProperty(text, "scrollWidth", { configurable: true, value: 200 })
    Object.defineProperty(text, "clientWidth", { configurable: true, value: 100 })
    hover(text)
    expect(screen.getByRole("tooltip")).toHaveTextContent("Full text")
  })

  describe("help variant", () => {
    const help = () => render(<HoverTooltip text="The name participants see." help describe><button type="button" aria-label="Help">?</button></HoverTooltip>)

    it("describes the trigger permanently, keeping the long text out of its name", () => {
      help()
      const trigger = screen.getByRole("button", { name: "Help" })
      expect(trigger).toHaveAccessibleDescription("The name participants see.")
      expect(trigger).toHaveAttribute("aria-expanded", "false")
    })

    it("does not open on focus, a click toggles it and Esc closes it and returns focus", () => {
      help()
      const trigger = screen.getByRole("button", { name: "Help" })
      fireEvent.focus(trigger)
      expect(screen.queryByRole("tooltip")).not.toBeInTheDocument()

      fireEvent.click(trigger)
      expect(screen.getByRole("tooltip")).toBeInTheDocument()
      expect(trigger).toHaveAttribute("aria-expanded", "true")
      fireEvent.click(trigger)
      expect(screen.queryByRole("tooltip")).not.toBeInTheDocument()

      fireEvent.click(trigger)
      fireEvent.keyDown(document, { key: "Escape" })
      expect(screen.queryByRole("tooltip")).not.toBeInTheDocument()
      expect(trigger).toHaveFocus()
    })

    it("closes on a press outside and stays open when the pointer leaves", () => {
      help()
      const trigger = screen.getByRole("button", { name: "Help" })
      fireEvent.click(trigger)
      leave(trigger)
      expect(screen.getByRole("tooltip")).toBeInTheDocument()
      fireEvent.pointerDown(document.body)
      expect(screen.queryByRole("tooltip")).not.toBeInTheDocument()
    })
  })
})

describe("HoverTooltip placing", () => {
  it("is never drawn inside the container of its trigger, and goes into the dialog the trigger is in", () => {
    const { container, unmount } = render(<div style={{ overflow: "hidden" }}><HoverTooltip text="Explanation" describe><button type="button">Button</button></HoverTooltip></div>)
    expect(screen.getByRole("tooltip", { hidden: true }).parentElement!.parentElement).toBe(document.body)
    expect(container).not.toContainElement(screen.getByRole("tooltip", { hidden: true }))
    unmount()
    render(<div role="dialog"><HoverTooltip text="Explanation" describe><button type="button">Button</button></HoverTooltip></div>)
    expect(screen.getByRole("tooltip", { hidden: true }).parentElement).toBe(screen.getByRole("dialog"))
  })
})

describe("a bubble that asks for the right side", () => {
  it.each([
    ["stands to the right while there is room", { left: 100, right: 300 }, "307px", "translate(0px, -50%)"],
    ["flips to the left when the right has none", { left: 700, right: 1000 }, "693px", "translate(-100%, -50%)"],
    ["goes above the row when neither side has", { left: 40, right: 1000 }, "520px", "translate(-50%, -100%)"],
  ])("%s", (_, row, left, transform) => {
    const bounds = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      if (this.getAttribute("role") === "tooltip") return { left: 0, right: 200, top: 0, bottom: 30, width: 200, height: 30 } as DOMRect
      return { ...row, top: 300, bottom: 330, width: row.right - row.left, height: 30 } as DOMRect
    })
    render(<HoverTooltip text="Клік: виключити" side="right"><button type="button">row</button></HoverTooltip>)
    act(() => screen.getByRole("button").focus())
    const bubble = screen.getByRole("tooltip", { hidden: true })
    expect(bubble.style.left).toBe(left)
    expect(bubble.style.transform).toBe(transform)
    bounds.mockRestore()
  })
})

describe("a bubble over a row of a list", () => {
  it.each([["above the row", 300, "293px", "translate(0px, -100%)"], ["below it when there is no room above", 10, "47px", "translate(0px)"]])("stands %s, from the row's text, and lets the mouse through", (_, top, at, transform) => {
    const bounds = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      if (this.getAttribute("role") === "tooltip") return { left: 0, right: 200, top: 0, bottom: 30, width: 200, height: 30 } as DOMRect
      return { left: this.hasAttribute("data-text") ? 132 : 100, right: 400, top, bottom: top + 30, width: 300, height: 30 } as DOMRect
    })
    render(<HoverTooltip text="Клік: виключити" alignTo="[data-text]" passive><button type="button"><span data-text="">row</span></button></HoverTooltip>)
    act(() => screen.getByRole("button").focus())
    const bubble = screen.getByRole("tooltip", { hidden: true })
    expect(bubble.style.left).toBe("132px")
    expect(bubble.style.top).toBe(at)
    expect(bubble.style.transform).toBe(transform)
    expect(bubble.style.pointerEvents).toBe("none")
    bounds.mockRestore()
  })
})
