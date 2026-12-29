import { describe, expect, it } from "vitest"
import { render, screen } from "@testing-library/react"

import { FieldLabel } from "./field-label"
import { SwitchBlock } from "./switch-block"
import { SelectMenu } from "@ui/controls/select-menu"
import { fireEvent } from "@testing-library/react"

describe("FieldLabel", () => {
  // Two fields side by side line up only when every label keeps the same gap to its control.
  it("keeps its own gap over the control it is bound to", () => {
    render(<><FieldLabel text="Bound" htmlFor="x" /><FieldLabel text="Heading" as="span" /></>)
    expect(screen.getByText("Bound").closest("div")).toHaveClass("mb-1")
    expect(screen.getByText("Heading").closest("div")).toHaveClass("mb-1")
  })

  it("adds no gap in a switch row", () => {
    render(<SwitchBlock label="On" checked={false} onCheckedChange={() => {}} />)
    expect(screen.getByText("On").closest("div")).toHaveClass("mb-0")
  })
})

describe("SelectMenu rows with a note", () => {
  it("write every option in the same weight", () => {
    render(<SelectMenu value="a" ariaLabel="Kind" onChange={() => {}} options={[{ value: "a", label: "Flag" }, { value: "b", label: "State", description: "not for events" }]} />)
    fireEvent.keyDown(screen.getByRole("button", { name: "Kind" }), { key: "ArrowDown" })
    expect(screen.getByText("State", { selector: "[role=menuitemradio] span" })).not.toHaveClass("font-medium")
  })
})
