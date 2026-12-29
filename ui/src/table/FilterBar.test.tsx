import { fireEvent, render, screen } from "@testing-library/react"
import { expect, it, vi } from "vitest"
import { FilterBar } from "./FilterBar"
import type { FilterBag, FilterDef } from "./filters"

const options = [{ value: "a", label: "Alpha" }, { value: "b", label: "Beta" }]
function open(def: Partial<FilterDef>, bag: FilterBag) {
  const onChange = vi.fn()
  render(<FilterBar defs={[{ key: "f", label: "Field", type: "choice", ops: ["in"], options, ...def }]} bag={bag} onChange={onChange} pinned={[]} onPinned={() => {}} />)
  fireEvent.click(screen.getByText("Field"))
  return onChange
}

it("marks a filter of one value with a dot and replaces the value", () => {
  const onChange = open({ single: true }, { f: { op: "in", v: ["a"] } })
  expect(screen.queryByRole("checkbox")).toBeNull()
  expect(screen.getByRole("radio", { name: "Alpha" })).toBeChecked()
  fireEvent.click(screen.getByRole("radio", { name: "Beta" }))
  expect(onChange).toHaveBeenCalledWith({ f: { op: "in", v: ["b"] } })
})

it("marks a filter of several values with checkboxes and adds the value", () => {
  const onChange = open({}, { f: { op: "in", v: ["a"] } })
  expect(screen.queryByRole("radio")).toBeNull()
  fireEvent.click(screen.getByRole("checkbox", { name: "Beta" }))
  expect(onChange).toHaveBeenCalledWith({ f: { op: "in", v: ["a", "b"] } })
})
