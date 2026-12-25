import { readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

// Fields standing in one row stay on one line: a label row is as high as its text, with or without "?" and the star, and
// the label stands 4px over its control.
const SRC = join(process.cwd(), "src")
const css = (readdirSync(SRC, { recursive: true }) as string[]).filter((name) => name.endsWith(".css"))
const read = (name: string) => readFileSync(join(SRC, name), "utf8")
const rules = css.flatMap((name) => [...read(name).replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((match) => ({ name, selector: match[1].trim(), body: match[2] })))
// The blocks that hold a label over its control.
const FIELD = /\.(?:ib-field|event-manage-field|event-manage-field__label|event-brand-field|event-live-field|event-live-editor__tool|event-live-links__fresh)$/
const HELP = /^\.(?:ib-help|event-brand-help|event-content-editor__help)$/

describe("field rows", () => {
  it("keeps 4px between a label and its control", () => {
    const fields = rules.filter((rule) => rule.selector.split(",").some((selector) => FIELD.test(selector.trim())))
    const wrong = fields.filter((rule) => /(?:^|;)\s*(?:row-)?gap:(?!\s*(?:4px|var\(--ib-1\))\s*(?:;|$))/.test(rule.body))
    expect(fields.length).toBeGreaterThan(5)
    expect(wrong.map((rule) => `${rule.name}: ${rule.selector}`)).toEqual([])
  })

  it('gives "?" no height of its own', () => {
    const help = rules.filter((rule) => HELP.test(rule.selector) && /(?:^|;)\s*height:/.test(rule.body))
    expect(help.length).toBeGreaterThan(2)
    expect(help.filter((rule) => !/margin(?:-block)?:-\d+px/.test(rule.body)).map((rule) => `${rule.name}: ${rule.selector}`)).toEqual([])
  })
})
