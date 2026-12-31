/**
 * A list opened in a dialog stands above it. jsdom computes no layers, so this guards the cause: every shared list is
 * drawn in the popover layer, and that layer is above the dialog's.
 */
import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"

const read = (file: string) => fs.readFileSync(path.resolve(import.meta.dirname, file), "utf8")

describe("lists in dialogs", () => {
  it("has the popover layer above the dialog layer", () => {
    const layer = (name: string) => Number(new RegExp(`--ib-z-${name}: (\\d+);`).exec(read("layers.css"))?.[1])
    expect(layer("popover")).toBeGreaterThan(layer("dialog"))
  })

  it("draws every shared list in the popover layer", () => {
    for (const file of ["controls/dropdown-menu.tsx", "controls/date-time-picker.tsx", "people/PersonField.tsx", "people/PeopleField.tsx", "table/FilterBar.tsx", "table/ColumnsMenu.tsx", "templates/editor/VariablePickerMenu.tsx"]) {
      const source = read(`../../../ui/src/${file}`)
      expect(source, file).toContain("z-(--ib-z-popover,")
      expect(source, file).not.toMatch(/[" ]z-\d/)
    }
  })
})
