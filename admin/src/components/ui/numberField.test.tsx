import { fireEvent, render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { NumberField, parseNumberInput } from "@ui/controls/number-field"

describe("the number field", () => {
  it("is the browser's number field with its limits", () => {
    render(<NumberField aria-label="n" min={1} max={10} value="3" onValue={() => {}} />)
    const field = screen.getByRole("spinbutton", { name: "n" })
    expect(field).toHaveAttribute("min", "1")
    expect(field).toHaveAttribute("max", "10")
    expect(field).toHaveAttribute("step", "1")
  })

  it("gives whole numbers only, or one fraction when allowed, and may be empty", () => {
    const whole = vi.fn(), part = vi.fn()
    render(<><NumberField aria-label="w" value="1" onValue={whole} /><NumberField aria-label="p" decimal value="1" onValue={part} /></>)
    fireEvent.change(screen.getByLabelText("w"), { target: { value: "-2" } })
    fireEvent.change(screen.getByLabelText("w"), { target: { value: "2.5" } })
    expect(whole).not.toHaveBeenCalled()
    fireEvent.change(screen.getByLabelText("w"), { target: { value: "" } })
    expect(whole).toHaveBeenCalledWith("")
    fireEvent.change(screen.getByLabelText("p"), { target: { value: "2.5" } })
    expect(part).toHaveBeenCalledWith("2.5")
    expect(screen.getByLabelText("p")).toHaveAttribute("step", "any")
  })

  it("leaves the number alone when the page is scrolled over it", () => {
    render(<NumberField aria-label="n" value="3" onValue={() => {}} />)
    const field = screen.getByLabelText("n")
    field.focus()
    fireEvent.wheel(field)
    expect(field).not.toHaveFocus()
  })

  it("reads empty as not set, positives as numbers and the rest as wrong", () => {
    expect(parseNumberInput("")).toBeNull()
    expect(parseNumberInput("0.5")).toBe(0.5)
    expect(parseNumberInput("0")).toBeNaN()
    expect(parseNumberInput("1.5", true)).toBeNaN()
  })
})
