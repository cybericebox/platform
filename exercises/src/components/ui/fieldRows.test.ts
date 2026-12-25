import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

// Fields standing in one row stay on one line: a label row is as high as its text, with or without "?" and the star, and
// the label stands 4px over its control.
const SRC = join(process.cwd(), "src")
const read = (name: string) => readFileSync(join(SRC, name), "utf8")
const files = (readdirSync(SRC, { recursive: true }) as string[]).filter((name) => name.endsWith(".tsx") && !name.endsWith(".test.tsx"))
// A block with another spacing whose first child is a label.
const WIDE_GAP = /className="[^"]*(?<![\w-])(?:space-y-(?:1\.5|2|3)|flex-col gap-(?:1\.5|2))(?![\w.-])[^"]*"[^<>]*>\s*(?:<(label|Label|FormLabel)\b[^<>]*>(?:[^<]|<span\b[^<]*<\/span>)*<\/\1>|<span className="[^"]*font-medium[^"]*">[^<]*<\/span>)/
// A composed field (several parts in one frame) has the control height too.
const OWN_FRAME = /className="(?:[^"]* )?flex h-(?:9|10|11|12) [^"]*rounded-md border/

describe("field rows", () => {
  it('gives "?" no height of its own, and every label row is one line of text high', () => {
    const help = read("components/ui/field-help.tsx")
    expect(help).toContain("-my-1 inline-flex h-6 w-6")
    expect(help).toContain("pointer-coarse:-my-2 pointer-coarse:h-8")
    expect(read("components/ui/field-label.tsx")).not.toMatch(/min-h-/)
    expect(read("components/ui/label.tsx")).toContain('"block text-sm font-medium leading-5')
    expect(read("styles/exercise-general.css")).not.toMatch(/\.general-field>div:first-child \{[^}]*min-height/)
  })

  it.each(files)("%s makes no label row taller by hand", (name) => {
    expect(read(name).match(/<FieldLabel[^>]*className="[^"]*min-h-(?!0\b)/)?.[0]).toBeUndefined()
  })

  it.each(files)("%s keeps 4px under a label and one field height", (name) => {
    const text = read(name)
    expect(text.match(WIDE_GAP)?.[0]).toBeUndefined()
    expect(text.match(OWN_FRAME)?.[0]).toBeUndefined()
  })
})
