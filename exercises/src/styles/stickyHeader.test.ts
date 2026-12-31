/**
 * A scrolled table: its header stands above everything the rows carry, and no row content lifts itself over it.
 */
import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"

const read = (file: string) => fs.readFileSync(path.resolve(import.meta.dirname, file), "utf8")

describe("the sticky table header", () => {
  const css = read("../../../ui/styles/table-app.css")

  it("is above the rows, and the table keeps its layers to itself", () => {
    expect(css).toContain(".ib-table thead th { z-index: 20; }")
    expect(css).toContain(".ib-table-wrap { isolation: isolate; }")
    for (const pinned of ["select", "pin"]) expect(css).toMatch(new RegExp(`th\\.ib-table__${pinned} \\{ z-index: 22;`))
  })

  it("has no cell content with a layer of its own", () => {
    expect(read("../components/exercises/catalog/CatalogCells.tsx")).not.toMatch(/(^|[\s"])z-(\d|\[)/m)
  })
})
