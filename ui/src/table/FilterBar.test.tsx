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

it("takes a value in, then out, then clears it, for a paired filter", () => {
  const pair: FilterDef[] = [{ key: "f", label: "Field", type: "choice", ops: ["in", "all"], options, without: "g" }, { key: "g", label: "Field", type: "choice", ops: ["in"], options, hidden: true }]
  let bag: FilterBag = {}
  const view = () => <FilterBar defs={pair} bag={bag} onChange={(next) => { bag = next; rerender(view()) }} pinned={["f"]} onPinned={() => {}} />
  const { rerender, container } = render(view())
  fireEvent.click(container.querySelector("[data-filter] button")!)
  const alpha = () => screen.getByRole("button", { name: /^Alpha: / })
  fireEvent.click(alpha())
  expect(bag).toEqual({ f: { op: "in", v: ["a"] } })
  expect(screen.queryByRole("radiogroup")).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: /^Beta: / }))
  fireEvent.click(screen.getAllByRole("radio")[1])
  expect(bag.f).toEqual({ op: "all", v: ["a", "b"] })
  expect(container.querySelector("[data-filter]")).toHaveTextContent("Field (усі):Alpha, Beta")
  // Each row says what its next click does; the mode is the segmented switch.
  expect(screen.getByRole("radiogroup", { name: "Як поєднувати" })).toBeInTheDocument()
  expect(alpha()).toHaveAccessibleDescription("Клік: виключити")
  fireEvent.click(alpha())
  expect(bag).toEqual({ f: { op: "in", v: ["b"] }, g: { op: "in", v: ["a"] } })
  expect(screen.getByRole("status")).toHaveTextContent("Alpha: виключено")
  expect(container.querySelector("[data-filter]")).toHaveTextContent("Field:Beta·без:Alpha")
  expect(container.querySelector("[data-filter] [data-excluded]")).toHaveTextContent("без:Alpha")
  expect(alpha()).toHaveAccessibleDescription("Клік: прибрати з фільтра")
  expect(screen.getByRole("button", { name: /^Beta: / })).toHaveAccessibleDescription("Клік: виключити")
  expect(container.querySelectorAll("[data-filter]")).toHaveLength(1)
  fireEvent.click(alpha())
  expect(bag).toEqual({ f: { op: "in", v: ["b"] } })
})

it("takes the chip of a paired filter away when the filters are reset", () => {
  const pair: FilterDef[] = [{ key: "f", label: "Field", type: "choice", ops: ["in", "all"], options, without: "g" }, { key: "g", label: "Field", type: "choice", ops: ["in"], options, hidden: true }]
  let bag: FilterBag = {}
  const view = () => <FilterBar defs={pair} bag={bag} onChange={(next) => { bag = next; rerender(view()) }} pinned={[]} onPinned={() => {}} />
  const { rerender, container } = render(view())
  fireEvent.click(screen.getByRole("button", { name: /Фільтр$/ }))
  fireEvent.click(screen.getByRole("button", { name: /^Field/ }))
  fireEvent.click(container.querySelector("[data-filter] button")!)
  fireEvent.click(screen.getByRole("button", { name: /^Alpha: / }))
  bag = {}
  rerender(view())
  expect(container.querySelector("[data-filter]")).toBeNull()
})

it("marks a filter of several values with checkboxes and adds the value", () => {
  const onChange = open({}, { f: { op: "in", v: ["a"] } })
  expect(screen.queryByRole("radio")).toBeNull()
  fireEvent.click(screen.getByRole("checkbox", { name: "Beta" }))
  expect(onChange).toHaveBeenCalledWith({ f: { op: "in", v: ["a", "b"] } })
})

it("says no filter was found for a search, and that all are added only when none is left", () => {
  const defs: FilterDef[] = [{ key: "f", label: "Field", type: "choice", ops: ["in"], options: [] }]
  const bar = (pinned: string[]) => <FilterBar defs={defs} bag={{}} onChange={() => {}} pinned={pinned} onPinned={() => {}} />
  const { rerender } = render(bar([]))
  fireEvent.click(screen.getByRole("button", { name: "Фільтр" }))
  fireEvent.change(screen.getByRole("searchbox", { name: "Пошук поля" }), { target: { value: "ыыы" } })
  expect(screen.getByText("Фільтрів не знайдено")).toBeInTheDocument()
  rerender(bar(["f"]))
  expect(screen.getByText("Усі поля вже додано")).toBeInTheDocument()
})
