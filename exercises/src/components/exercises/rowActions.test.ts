/**
 * One rule for the icons of a row in the editor (styles/row-icons.css): nothing at rest, shown for the hovered or focused
 * row, only the innermost one of nested rows, always on touch. A delete icon is grey and red only under the pointer.
 */
import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"

const dir = path.dirname(new URL(import.meta.url).pathname)
const read = (file: string) => fs.readFileSync(path.join(dir, file), "utf8")
const css = read("../../styles/row-icons.css")

describe("row icons", () => {
  it("shows them for the innermost hovered or focused row, and always on touch", () => {
    expect(css).toContain(".group{--row-icons:0}")
    expect(css).toContain(".group:is(:hover,:focus-within):not(:has(.group:hover)){--row-icons:1}")
    expect(css).toMatch(/@media \(hover:none\),\(pointer:coarse\)\{\.group\{--row-icons:1\}\}/)
    for (const name of ["row-reveal", "hint-row-actions", "subtask-file-actions"]) expect(css).toContain(`.${name}`)
  })

  it("comes with the shared row actions, so a list needs no classes of its own", () => {
    expect(read("RemoveAction.tsx")).toContain('cn(REVEAL_ON_HOVER, wrapperClassName)')
    expect(read("RowActions.tsx")).toContain("row-reveal")
    expect(read("RemoveAction.tsx")).not.toContain("text-destructive")
  })
})
