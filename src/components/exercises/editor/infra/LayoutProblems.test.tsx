import { describe, expect, it, vi } from "vitest"
import { fireEvent, screen } from "@testing-library/react"

vi.mock("@/i18n/t", () => ({ t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key}${JSON.stringify(vars)}` : key) }))

import { node, renderInEditor, task } from "../tasks/harness"
import { LayoutProblems } from "./LayoutProblems"

const visual = { version: 1, positions: { ghost: { x: 0.5, y: 0.5 } } }

describe("LayoutProblems", () => {
  const render = (readOnly: boolean) => {
    const result = renderInEditor(<LayoutProblems variantIndex={0} readOnly={readOnly} />, { variants: [{ tasks: [task("task_1", "Check")], devices: [node("d1", "web")] }] })
    result.handles.form.setValue("Variants.0.Topology.VisualRender", visual)
    return result
  }

  it("names the entry and removes it", async () => {
    const { values } = render(false)
    fireEvent.click(await screen.findByRole("button", { name: /ed.c.layout.remove/ }))
    expect(values().Variants[0].Topology.VisualRender).toEqual({ version: 1, positions: {} })
    expect(screen.queryByRole("list")).toBeNull()
  })

  it("has nothing to press in a read-only view", async () => {
    render(true)
    expect(await screen.findByRole("list")).toBeInTheDocument()
    expect(screen.queryByRole("button")).toBeNull()
  })
})
