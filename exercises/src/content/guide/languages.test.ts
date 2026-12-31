import { describe, expect, it } from "vitest"
import { GUIDE_LOADERS, GUIDE_ORDER } from "./registry"

// The two languages are one guide: the same chapters, the same headings in the same order with the same anchors, the
// same tables, rows, terms, steps, notes and links.
const shape = (html: string) => {
  const count = (re: RegExp) => [...html.matchAll(re)].length
  return {
    headings: [...html.matchAll(/<(h[234])(?: id="([^"]*)")?[^>]*>/g)].map((m) => `${m[1]}${m[2] ? `#${m[2]}` : ""}`),
    links: [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1]).sort(),
    tables: count(/<table/g), rows: count(/<tr[ >]/g), terms: count(/<dt>/g), items: count(/<li[ >]/g),
    notes: count(/class="g-callout /g), pre: count(/<pre/g), paragraphs: count(/<p[ >]/g),
  }
}

describe("the guide in both languages", () => {
  it.each(GUIDE_ORDER)("%s is the same page in Ukrainian and in English", async (slug) => {
    const uk = await GUIDE_LOADERS.uk[slug]()
    const en = await GUIDE_LOADERS.en[slug]()
    expect(shape(en.html)).toEqual(shape(uk.html))
    expect(Boolean(en.lead)).toBe(Boolean(uk.lead))
    // no Ukrainian left in the English text
    expect(`${en.lead} ${en.html}`.match(/[а-яіїєґ]{2,}/i)?.[0]).toBeUndefined()
  })
})
