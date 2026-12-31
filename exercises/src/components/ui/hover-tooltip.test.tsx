import { fireEvent, render, screen } from "@testing-library/react"
import { act } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { FieldHelp } from "./field-help"
import { HoverTooltip } from "./hover-tooltip"

// One behaviour on every site: a hover opens the bubble after 300 ms and it goes shortly after the pointer leaves.
const hover = (element: Element) => { fireEvent.pointerEnter(element); act(() => { vi.advanceTimersByTime(300) }) }
const leave = (element: Element) => { fireEvent.pointerLeave(element); act(() => { vi.advanceTimersByTime(150) }) }

describe("HoverTooltip", () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it("closes on pointer leave even when its trigger keeps focus", () => {
    render(<HoverTooltip text="Пояснення"><button type="button">Довідка</button></HoverTooltip>)
    const trigger = screen.getByRole("button", { name: "Довідка" })

    hover(trigger)
    fireEvent.pointerDown(trigger)
    fireEvent.focus(trigger)
    fireEvent.click(trigger)
    expect(screen.getByRole("tooltip")).toBeInTheDocument()

    leave(trigger)
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument()
  })

  it("closes when the pointer moves outside after opening", () => {
    render(<HoverTooltip text="Пояснення"><button type="button">Довідка</button></HoverTooltip>)
    hover(screen.getByRole("button", { name: "Довідка" }))
    expect(screen.getByRole("tooltip")).toBeInTheDocument()

    fireEvent.pointerMove(document.body)
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument()
  })

  it("closes when the pointer leaves the browser window", () => {
    render(<HoverTooltip text="Пояснення"><button type="button">Довідка</button></HoverTooltip>)
    hover(screen.getByRole("button", { name: "Довідка" }))
    expect(screen.getByRole("tooltip")).toBeInTheDocument()

    fireEvent.pointerOut(window, { relatedTarget: null })
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument()
  })

  it("closes when the browser loses focus", () => {
    render(<HoverTooltip text="Пояснення"><button type="button">Довідка</button></HoverTooltip>)
    hover(screen.getByRole("button", { name: "Довідка" }))
    expect(screen.getByRole("tooltip")).toBeInTheDocument()

    fireEvent.blur(window)
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument()
  })

  it("places a long tooltip below when it would be clipped above", () => {
    const bounds = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      const height = this.getAttribute("role") === "tooltip" ? 300 : 20
      return { left: 100, right: 120, top: 80, bottom: 80 + height, width: 20, height,
        x: 100, y: 80, toJSON: () => ({}) } as DOMRect
    })
    try {
      render(<HoverTooltip text={"Довга підказка ".repeat(30)}><button type="button">Довідка</button></HoverTooltip>)
      hover(screen.getByRole("button", { name: "Довідка" }))
      expect(screen.getByRole("tooltip")).toHaveStyle({ top: "107px", transform: "translate(-50%, 0)" })
    } finally {
      bounds.mockRestore()
    }
  })
  it("describes the child for a screen reader whether the bubble is open or not", () => {
    render(<HoverTooltip text="Пояснення" describe><button type="button">Довідка</button></HoverTooltip>)
    const trigger = screen.getByRole("button", { name: "Довідка" })
    expect(trigger).toHaveAccessibleDescription("Пояснення")

    fireEvent.focus(trigger)
    fireEvent.blur(trigger)
    expect(trigger).toHaveAccessibleDescription("Пояснення")
  })

  it("opens a truncated hint only when the text overflows", () => {
    render(<HoverTooltip text="Повний текст" truncated><span>Повний текст</span></HoverTooltip>)
    const text = screen.getByText("Повний текст")
    hover(text)
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument()

    Object.defineProperty(text, "scrollWidth", { configurable: true, value: 200 })
    Object.defineProperty(text, "clientWidth", { configurable: true, value: 100 })
    hover(text)
    expect(screen.getByRole("tooltip")).toHaveTextContent("Повний текст")
  })
})

describe("HoverTooltip — short labels", () => {
  afterEach(() => { vi.useRealTimers() })

  it("keeps a short label on one line and a long one wrapping", () => {
    vi.useFakeTimers()
    const { unmount } = render(<HoverTooltip text="Завантажити VPN‑конфігурацію"><button type="button">a</button></HoverTooltip>)
    hover(screen.getByRole("button", { name: "a" }))
    expect(screen.getByRole("tooltip").className).toContain("whitespace-nowrap")
    unmount()
    render(<HoverTooltip text={"дуже довге пояснення ".repeat(5)}><button type="button">b</button></HoverTooltip>)
    hover(screen.getByRole("button", { name: "b" }))
    expect(screen.getByRole("tooltip").className).not.toContain("whitespace-nowrap")
  })

  it("follows its trigger when the trigger moves while open", () => {
    render(<HoverTooltip text="Пояснення"><button type="button">Довідка</button></HoverTooltip>)
    const trigger = screen.getByRole("button", { name: "Довідка" })
    let top = 300
    trigger.parentElement!.getBoundingClientRect = () => ({ left: 100, right: 130, top, bottom: top + 30, width: 30, height: 30, x: 100, y: top, toJSON: () => ({}) })
    vi.useFakeTimers()
    hover(trigger)
    expect(screen.getByRole("tooltip").style.top).toBe("293px")

    top = 400
    act(() => { vi.advanceTimersByTime(50) })
    expect(screen.getByRole("tooltip").style.top).toBe("393px")
  })
})

describe("HoverTooltip — contract", () => {
  afterEach(() => { vi.useRealTimers() })

  it("opens a real mouse hover only after 300 ms, never for touch", () => {
    vi.useFakeTimers()
    render(<HoverTooltip text="Пояснення"><button type="button">a</button></HoverTooltip>)
    const trigger = screen.getByRole("button", { name: "a" })
    fireEvent.pointerEnter(trigger, { pointerType: "touch" })
    act(() => { vi.advanceTimersByTime(500) })
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument()
    fireEvent.pointerLeave(trigger)

    fireEvent.pointerEnter(trigger, { pointerType: "mouse" })
    act(() => { vi.advanceTimersByTime(299) })
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument()
    act(() => { vi.advanceTimersByTime(2) })
    expect(screen.getByRole("tooltip")).toBeInTheDocument()
  })

  it("keeps the bubble while the pointer is on it and closes on Esc", () => {
    vi.useFakeTimers()
    render(<HoverTooltip text="Пояснення"><button type="button">a</button></HoverTooltip>)
    const trigger = screen.getByRole("button", { name: "a" })
    hover(trigger)
    const bubble = screen.getByRole("tooltip")
    expect(bubble.className).not.toContain("pointer-events-none")
    fireEvent.pointerLeave(trigger, { relatedTarget: bubble })
    fireEvent.pointerMove(bubble)
    expect(screen.getByRole("tooltip")).toBeInTheDocument()

    fireEvent.keyDown(document.body, { key: "Escape" })
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument()
    // dismissed until the pointer leaves: the same hover does not reopen it
    hover(trigger)
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument()
    leave(trigger)
    hover(trigger)
    expect(screen.getByRole("tooltip")).toBeInTheDocument()
  })

  it("keeps a reason in aria-describedby permanently with describe=always", () => {
    render(<HoverTooltip text="Спершу збережіть" describe="always"><button type="button" aria-disabled="true">Тест</button></HoverTooltip>)
    expect(screen.getByRole("button", { name: "Тест" })).toHaveAccessibleDescription("Спершу збережіть")
  })
})

describe("FieldHelp", () => {
  it(`is named "Help", describes by the text, toggles on tap and does not open on focus`, () => {
    render(<FieldHelp text="Назва, яку бачать учасники." />)
    const button = screen.getByRole("button", { name: "Довідка" })
    expect(button).toHaveAccessibleDescription("Назва, яку бачать учасники.")

    fireEvent.focus(button)
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument()

    fireEvent.pointerDown(button, { pointerType: "touch" })
    fireEvent.click(button)
    expect(screen.getByRole("tooltip")).toHaveTextContent("Назва, яку бачать учасники.")

    fireEvent.click(button)
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument()

    fireEvent.click(button)
    fireEvent.pointerDown(document.body, { pointerType: "touch" })
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument()
  })

  it("shows the reason of a disabled control on a tap, which a phone never gets by hover", () => {
    render(<HoverTooltip text="Needs approval" describe><button type="button" disabled className="pointer-events-none">Publish</button></HoverTooltip>)
    const wrapper = screen.getByRole("button", { name: "Publish" }).parentElement!
    // pointer-events:none on the disabled button: the tap lands on the wrapper.
    fireEvent.pointerDown(wrapper, { pointerType: "touch" })
    fireEvent.click(wrapper)
    expect(screen.getByRole("tooltip")).toHaveTextContent("Needs approval")
    fireEvent.pointerDown(document.body, { pointerType: "touch" })
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument()
  })

  it("leaves a tap on an enabled control to the control", () => {
    render(<HoverTooltip text="Open the lab"><button type="button">Open</button></HoverTooltip>)
    const button = screen.getByRole("button", { name: "Open" })
    fireEvent.pointerDown(button, { pointerType: "touch" })
    fireEvent.click(button)
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument()
  })

  it("does not toggle on a mouse click on a disabled control's wrapper (hover already shows it)", () => {
    render(<HoverTooltip text="Needs approval"><button type="button" disabled className="pointer-events-none">Publish</button></HoverTooltip>)
    const wrapper = screen.getByRole("button", { name: "Publish" }).parentElement!
    fireEvent.pointerDown(wrapper, { pointerType: "mouse" })
    fireEvent.click(wrapper)
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument()
  })
})

describe("HoverTooltip and a pointer at rest", () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it("stays closed for content that appears under the pointer and opens at the first move over it", () => {
    render(<HoverTooltip text="Explanation"><button type="button">Row</button></HoverTooltip>)
    const row = screen.getByRole("button", { name: "Row" })
    const at = (x: number) => ({ clientX: x, clientY: 50 })
    // jsdom has no PointerEvent: a mouse event under the pointer's name keeps the coordinates.
    const pointer = (target: Element, type: string, x: number) => fireEvent(target, new MouseEvent(type, { bubbles: true, ...at(x) }))
    pointer(document.body, "pointerdown", 40)
    fireEvent.mouseEnter(row.parentElement!, at(40))
    act(() => { vi.advanceTimersByTime(300) })
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument()
    pointer(row, "pointermove", 42)
    act(() => { vi.advanceTimersByTime(300) })
    expect(screen.getByRole("tooltip")).toHaveTextContent("Explanation")
  })
})

describe("HoverTooltip passive", () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it("opens only at a move over the row, not when the row appears under the pointer", () => {
    render(<HoverTooltip text="Explanation" passive><button type="button">Row</button></HoverTooltip>)
    const row = screen.getByRole("button", { name: "Row" })
    const pointer = (target: Element, type: string, x: number) => fireEvent(target, new MouseEvent(type, { bubbles: true, clientX: x, clientY: 50 }))
    pointer(document.body, "pointermove", 40)
    fireEvent.pointerEnter(row.parentElement!)
    fireEvent.mouseEnter(row.parentElement!)
    pointer(row, "pointermove", 40)
    act(() => { vi.advanceTimersByTime(300) })
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument()
    pointer(row, "pointermove", 42)
    act(() => { vi.advanceTimersByTime(300) })
    expect(screen.getByRole("tooltip")).toHaveTextContent("Explanation")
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
