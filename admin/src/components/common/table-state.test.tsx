import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { TableState } from "@ui/table/DsTable"

afterEach(cleanup)

const draw = (props: Partial<Parameters<typeof TableState>[0]>) => render(<table><TableState colSpan={1} kind="empty" message="m" {...props} /></table>)

describe("an empty table", () => {
  it("draws a picture, not the tray icon", () => {
    const { container } = draw({})
    expect(container.querySelector("[data-state-picture]")).not.toBeNull()
    expect(container.querySelector(".ib-empty__icon")).toBeNull()
    expect(container.querySelector(".state-pic--search")).toBeNull()
    expect(screen.queryByRole("button")).toBeNull()
  })

  it("draws \"nothing found\" after filters and offers to reset them", () => {
    const onReset = vi.fn()
    const { container } = draw({ picture: "search", onReset })
    expect(container.querySelector(".state-pic--search")).not.toBeNull()
    fireEvent.click(screen.getByRole("button"))
    expect(onReset).toHaveBeenCalledOnce()
  })
})
