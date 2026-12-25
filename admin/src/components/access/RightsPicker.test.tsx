import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { useState } from "react"
import type { RightInfo, RoleKind } from "@/api/access"
import { RightsPicker } from "./RightsPicker"

const right = (Right: string, Object: RightInfo["Object"], Requires: string[] = [], SecondFactor = false): RightInfo =>
  ({ Right, Object, Section: Object === "platform" ? "people" : Object === "module" ? "modules" : "event", AllOnly: Object === "platform", Requires, SecondFactor, Dangerous: false })
const catalogue = [
  right("users.view", "platform"), right("users.delete", "platform", ["users.view"], true),
  right("event.see", "event"), right("module.list", "module"),
]
const held = new Set(catalogue.map((r) => r.Right))

function Picker({ start = [], kind = "platform", changed }: { start?: string[]; kind?: RoleKind; changed?: (set: string[]) => void }) {
  const [chosen, setChosen] = useState(new Set(start))
  return <RightsPicker kind={kind} catalogue={catalogue} chosen={chosen} held={held} readOnly={false}
    onChange={(next) => { setChosen(next); changed?.([...next].sort()) }} />
}

describe("rights of a role", () => {
  afterEach(cleanup)

  it("opens only the sections with something chosen, and a search opens what it finds", () => {
    render(<Picker />)
    expect(screen.getByRole("button", { name: /Люди.*0 з 2/ })).toHaveAttribute("aria-expanded", "false")
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "обліков" } })
    expect(screen.getByLabelText("Видаляти облікові записи")).toBeInTheDocument()
    expect(screen.queryByLabelText("Бачити людей")).not.toBeInTheDocument()
  })

  it("switches the required right on with a right, and off with it everything that needs it", () => {
    const changed = vi.fn()
    render(<Picker start={["users.view"]} changed={changed} />)
    fireEvent.click(screen.getByLabelText("Видаляти облікові записи"))
    expect(changed).toHaveBeenLastCalledWith(["users.delete", "users.view"])
    fireEvent.click(screen.getByLabelText("Бачити людей"))
    expect(changed).toHaveBeenLastCalledWith([])
  })

  it("shows a section of a role one may not change as partly chosen", () => {
    const some = new Set(["users.view"])
    render(<RightsPicker kind="platform" catalogue={catalogue} chosen={some} held={some} readOnly onChange={() => {}} />)
    const box = screen.getByRole<HTMLInputElement>("checkbox", { name: /Люди/ })
    expect(box.checked).toBe(false)
    expect(box.indeterminate).toBe(true)
  })

  it("marks and filters the rights that need a second factor", () => {
    render(<Picker start={["users.view"]} />)
    expect(screen.getAllByRole("img", { name: "Потрібен другий фактор" })).toHaveLength(1)
    fireEvent.click(screen.getByRole("switch"))
    expect(screen.queryByLabelText("Бачити людей")).not.toBeInTheDocument()
  })

  it("shows a role of events only what it can hold", () => {
    render(<Picker kind="event" />)
    expect(screen.getAllByRole("radio").map((kind) => kind.textContent)).toEqual(["Заходи", "Завдання"])
  })
})
