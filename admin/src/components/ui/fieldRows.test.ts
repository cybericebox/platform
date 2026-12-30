import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

// Fields standing in one row stay on one line: a label row is as high as its text, with or without "?" and the star, and
// the label stands 4px over its control.
const SRC = join(process.cwd(), "src")
const read = (name: string) => readFileSync(join(SRC, name), "utf8")
// The shared components of ui/ are held to the same rule.
const under = (dir: string) => (readdirSync(join(SRC, dir), { recursive: true }) as string[]).map((name) => join(dir, name))
const files = [...(readdirSync(SRC, { recursive: true }) as string[]), ...under("../../ui/src")].filter((name) => name.endsWith(".tsx") && !name.endsWith(".test.tsx"))
// A block with another spacing whose first child is a label standing over its field.
const WIDE_GAP = /className="[^"]*(?<![\w-])(?:space-y-(?:1\.5|2|3)|flex-col gap-(?:1\.5|2))(?![\w.-])[^"]*"[^<>]*>\s*(?:<(label|Label|FieldLabel|FormLabel)\b[^<>]*>(?:[^<]|<span\b[^<]*<\/span>)*<\/\1>|<span className="[^"]*font-medium[^"]*">[^<]*<\/span>)/
// A composed field (several parts in one frame) has the control height too.
const OWN_FRAME = /className="(?:[^"]* )?flex h-(?:9|10|11|12) [^"]*rounded-md border/

describe("field rows", () => {
  it('gives "?" no height of its own', () => {
    const css = read("styles/ds/tooltip.css")
    expect(css).toMatch(/\.ib-help\{[^}]*width:24px;height:24px;margin:-4px 0;/)
    expect(css).toContain(".ib-help{width:32px;height:32px;margin:-8px 0}")
    expect(read("components/ui/field-label.tsx")).not.toMatch(/min-h-/)
  })

  it.each(files.filter((name) => !name.endsWith("field-label.tsx")))("%s builds no label row beside FieldLabel", (name) => {
    expect(read(name).match(/<label\b(?![^>]*cursor-pointer)[^>]*>[^<]*(?:<span[^<]*<\/span>[^<]*)*<\/label>\s*(?:<span[^<]*<\/span>\s*)?<FieldHelp\b/)?.[0]).toBeUndefined()
  })

  it.each(files)("%s keeps 4px under a label and one field height", (name) => {
    const text = read(name)
    expect(text.match(WIDE_GAP)?.[0]).toBeUndefined()
    expect(text.match(OWN_FRAME)?.[0]).toBeUndefined()
  })
})
