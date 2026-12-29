// A button, or a link that works as one, never carries the browser's `title` bubble: its words come from the shared
// tooltip (which does not open at a touch). Removing icons turn red by the one class.
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import ts from "typescript"
import { describe, expect, it } from "vitest"

const root = join(import.meta.dirname, "../../..")
const sources = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => entry.isDirectory()
  ? sources(join(dir, entry.name))
  : entry.name.endsWith(".tsx") && !entry.name.includes(".test.") ? [join(dir, entry.name)] : [])

function titledControls(file: string): string[] {
  const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const found: string[] = []
  const visit = (node: ts.Node) => {
    if ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node))
      && /^(button|a|Link)$|Button$|Trigger$/.test(node.tagName.getText())
      && node.attributes.properties.some((attribute) => ts.isJsxAttribute(attribute) && attribute.name.getText() === "title")) {
      found.push(`${file.slice(root.length + 1)}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`)
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return found
}

describe("no browser title on a button", () => {
  it("holds on every site and in the shared components", () => {
    expect(["event/src", "admin/src", "exercises/src", "id/src", "ui/src"].flatMap((dir) => sources(join(root, dir))).flatMap(titledControls)).toEqual([])
  })
})
