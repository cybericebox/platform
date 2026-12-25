import { describe, expect, it } from "vitest"
import { llmDigest as ukDigest } from "./llm"
import { llmDigest } from "./en/llm"
import { GUIDE_LOADERS, GUIDE_ORDER } from "./registry"

const all = (text: string, re: RegExp) => [...text.matchAll(re)].map((m) => m[1])
// What a page is built of: the English page has the same sections, anchors, links, tables, rows and list items.
const shape = (html: string) => ({
  ids: all(html, /\sid="([^"]+)"/g),
  links: all(html, /href="([^"]+)"/g),
  headings: all(html, /<(h[1-6])[\s>]/g),
  tables: all(html, /<(table)[\s>]/g).length,
  rows: all(html, /<(tr)>/g).length,
  items: all(html, /<(li)[\s>]/g).length,
  notes: all(html, /class="(g-callout [^"]+)"/g),
})
/** The one Ukrainian word the English text quotes: the suffix import gives a repeated name. */
const QUOTED = /« \(імпорт N\)»|“ \(імпорт N\)”/g
const CYRILLIC = /\p{Script=Cyrillic}/u

describe("the English guide", () => {
  it.each(GUIDE_ORDER)("%s has the structure and anchors of the Ukrainian page", async (slug) => {
    const [uk, en] = await Promise.all([GUIDE_LOADERS.uk[slug](), GUIDE_LOADERS.en[slug]()])
    expect(shape(en.html)).toEqual(shape(uk.html))
    expect(en.lead.length).toBeGreaterThan(10)
  })

  it.each(GUIDE_ORDER)("%s is in English and says «module», not «exercise»", async (slug) => {
    const { html, lead } = await GUIDE_LOADERS.en[slug]()
    const text = `${lead} ${html}`.replace(QUOTED, "")
    expect(text).not.toMatch(CYRILLIC)
    expect(text).not.toContain("«")
    // the keys and the schema of the archive keep their names
    const prose = text.replaceAll("<wbr>", "").replace(/cib-exercise|exercise\.(?:json|yaml|name|description|tags|id)|\bexercise: \{|no_exercise_id/g, "")
    expect([...prose.matchAll(/.{0,30}(?:exercise|sub-?task).{0,30}/gi)].map((m) => m[0])).toEqual([])
    expect(html).not.toMatch(/Cyber ICE Box/)
  })

  it("has the digest section by section", () => {
    const sections = (text: string) => text.match(/^=== .+ ===$/gm) ?? []
    expect(sections(llmDigest)).toHaveLength(sections(ukDigest).length)
    expect(llmDigest.replace(QUOTED, "")).not.toMatch(CYRILLIC)
    const rules = llmDigest.split("=== GENERATOR RULES ===")[1].split("===")[0]
    for (let n = 1; n <= 17; n++) expect(rules, `rule ${n}`).toContain(`${n} `)
  })
})
