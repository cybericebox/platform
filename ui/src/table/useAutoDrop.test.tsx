import { render } from "@testing-library/react"
import { useRef } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { useAutoDrop } from "./useAutoDrop"

// Every column is 100px wide in a box of 250px: the table gives up columns until it fits.
function Table({ order, display = "table" }: { order: string[]; display?: string }) {
  const box = useRef<HTMLDivElement>(null)
  const table = useRef<HTMLTableElement>(null)
  const gone = useAutoDrop(box, table, order, "rows")
  return <div ref={box}><table ref={table} style={{ display }} data-gone={[...gone].join(" ")} /></div>
}

describe("useAutoDrop", () => {
  afterEach(() => vi.restoreAllMocks())
  function sizes(columns: number) {
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (this: HTMLElement) { return this.tagName === "TABLE" ? 100 * (columns - (this.dataset.gone ? this.dataset.gone.split(" ").length : 0)) : 0 })
    vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(250)
  }

  it("gives up the least important columns only until the table fits", () => {
    sizes(4)
    const { container } = render(<Table order={["updated", "memory", "cpu"]} />)
    expect(container.querySelector("table")?.dataset.gone).toBe("updated memory")
  })

  it("keeps everything that may not go, and every column of a table drawn as cards", () => {
    sizes(4)
    expect(render(<Table order={["updated"]} />).container.querySelector("table")?.dataset.gone).toBe("updated")
    expect(render(<Table order={["updated"]} display="block" />).container.querySelector("table")?.dataset.gone).toBe("")
  })
})
