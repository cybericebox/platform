import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

// Fields standing in one row stay on one line: a label row is as high as its text, with or without "?" and the star, and
// the label stands 4px over its control.
const SRC = join(process.cwd(), "src")
const read = (name: string) => readFileSync(join(SRC, name), "utf8")
const files = (readdirSync(SRC, { recursive: true }) as string[]).filter((name) => name.endsWith(".tsx") && !name.endsWith(".test.tsx"))
// A block with another spacing whose first child is a label.
const WIDE_GAP = /className="[^"]*(?<![\w-])(?:space-y-(?:1\.5|2|3)|flex-col gap-(?:1\.5|2))(?![\w.-])[^"]*"[^<>]*>\s*(?:<(label|Label|FieldLabel|FormLabel)\b[^<>]*>(?:[^<]|<span\b[^<]*<\/span>)*<\/\1>|<span className="[^"]*font-medium[^"]*">[^<]*<\/span>)/
// A composed field (several parts in one frame) has the control height too.
const OWN_FRAME = /className="(?:[^"]* )?flex h-(?:9|10|11|12) [^"]*rounded-md border/

describe("field rows", () => {
  it('gives "?" no height of its own, and a label is a block so that the 4px under it apply', () => {
    const css = read("components/ui/tooltip.css")
    expect(css).toMatch(/\.ib-help\{[^}]*width:24px;height:24px;margin:-4px 0;/)
    expect(css).toContain(".ib-help{width:32px;height:32px;margin:-8px 0}")
    expect(read("components/ui/label.tsx")).toContain('"block text-sm font-medium')
  })

  it.each(files)("%s writes no inline label over a field", (name) => {
    expect(read(name).match(/<label\b[^<>]*className="text-sm font-medium/)?.[0]).toBeUndefined()
  })

  it.each(files)("%s keeps 4px under a label and one field height", (name) => {
    const text = read(name)
    expect(text.match(WIDE_GAP)?.[0]).toBeUndefined()
    expect(text.match(OWN_FRAME)?.[0]).toBeUndefined()
  })
})
