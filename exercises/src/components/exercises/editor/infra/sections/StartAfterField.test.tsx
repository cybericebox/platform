import { describe, expect, it, vi } from "vitest"
import { fireEvent, screen } from "@testing-library/react"

vi.mock("@/i18n/t", () => ({ t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key}${JSON.stringify(vars)}` : key) }))

import { node, renderInEditor, task } from "../../tasks/harness"
import { StartAfterField } from "./StartAfterField"

describe("StartAfterField", () => {
  it("is empty by default, offers the other nodes and writes their ids", () => {
    const { values } = renderInEditor(<StartAfterField variantIndex={0} deviceIndex={0} deviceId="d1" disabled={false} />, { variants: [{ tasks: [task("task_1", "Check")], devices: [node("d1", "web"), node("d2", "db")] }] })
    const trigger = screen.getByRole("button", { name: "ed.c.main.startAfter" })
    expect(trigger).toHaveTextContent("ed.c.main.startAfterNone")
    fireEvent.keyDown(trigger, { key: "ArrowDown" })
    const items = screen.getAllByRole("menuitemcheckbox")
    expect(items.map((item) => item.textContent)).toEqual(["db"])
    fireEvent.click(items[0])
    expect(values().Variants[0].Topology.Devices[0].StartAfter).toEqual(["d2"])
  })
})
