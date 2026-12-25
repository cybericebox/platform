import { describe, expect, it } from "vitest"
import fs from "node:fs"
import path from "node:path"

/** The sidebar colours «ICE» with a variable of ours, not a DS token: undeclared, the word silently stays white. */
describe("the ICE of the wordmark", () => {
  it("has its colours declared, on the page and on the brand sidebar", () => {
    const css = fs.readFileSync(path.resolve(import.meta.dirname, "../app/globals.css"), "utf8")
    expect(css).toMatch(/--ib-ice:\s*#/)
    expect(css).toMatch(/--ib-ice-on-brand:\s*#/)
  })
})
