import { describe, expect, it } from "vitest"
import { readdirSync, readFileSync, statSync } from "node:fs"
import { join, resolve } from "node:path"

// A chosen item of a menu is marked by selection-mark.css (a filled dot, or a round check mark for several), drawn from role and aria-checked.
// A Radix indicator child would draw a second mark, so no menu item carries one.
const root = resolve(import.meta.dirname, "..")
const sources = (dir: string): string[] => readdirSync(dir).flatMap(name => {
  const path = join(dir, name)
  if (statSync(path).isDirectory()) return sources(path)
  return /\.tsx$/.test(name) && !/\.test\.tsx$/.test(name) ? [path] : []
})

describe("the mark of a chosen menu item", () => {
  it("is drawn by CSS: no ItemIndicator in any menu", () => {
    const withIndicator = sources(join(root, "src")).filter(file => readFileSync(file, "utf8").includes("ItemIndicator"))
    expect(withIndicator.map(file => file.slice(root.length + 1))).toEqual([])
  })
  it("is loaded after the select styles", () => {
    const styles = readFileSync(join(root, "src/app/siteStyles.ts"), "utf8")
    expect(styles.indexOf("selection-mark.css")).toBeGreaterThan(styles.indexOf("select.css"))
  })
})
