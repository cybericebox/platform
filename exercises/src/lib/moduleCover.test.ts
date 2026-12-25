// The drawn cover: the same picture for the same answer on every site. moduleCover.ts, moduleCoverParts.ts,
// module-cover.css, this test and tests/module-cover-vectors.json are identical copies in both repositories; the vectors
// pin the drawings and the files.
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

import vectors from "../../tests/module-cover-vectors.json"
import { drawModuleCover } from "./moduleCover"
import { PARTS } from "./moduleCoverParts"

const sha = (text: string) => createHash("sha256").update(text).digest("hex")
const source = (path: string) => readFileSync(join(import.meta.dirname, path), "utf8")
const css = source("../styles/module-cover.css")

// WCAG relative luminance and contrast of #rrggbb.
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a: string, b: string) => {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y)
  return (high + 0.05) / (low + 0.05)
}
const values = (dark: boolean, name: "g" | "i" | "a") => {
  // the colour rules only: what stands before the media queries
  const rules = css.slice(0, css.indexOf("/* one picture per width */")).split("\n").filter((line) => line.includes("--") && line.startsWith("[data-theme=\"dark\"]") === dark)
  return rules.flatMap((line) => [...line.matchAll(new RegExp(`--${name}:(#[0-9A-F]{6})`, "g"))].map((found) => found[1]))
}

describe("drawn module cover", () => {
  it("is the shared copy", () => {
    expect(sha(source("moduleCover.ts"))).toBe(vectors.files["moduleCover.ts"])
    expect(sha(source("moduleCoverParts.ts"))).toBe(vectors.files["moduleCoverParts.ts"])
    expect(sha(css)).toBe(vectors.files["module-cover.css"])
  })

  it.each(vectors.covers)("draws $objects with the seed $seed", ({ objects, seed, title, ground, accent, drawing }) => {
    const drawn = drawModuleCover({ Objects: objects, Seed: seed }, title)
    expect([drawn.ground, drawn.accent, sha(JSON.stringify(drawn.views)).slice(0, 16)]).toEqual([ground, accent, drawing])
  })

  it("keeps the arrangement of a renamed module; only the drawing made of letters follows the name", () => {
    const chosen = { Objects: ["terminal", "key"], Seed: "0123456789abcdef" }
    expect(drawModuleCover(chosen, "Перший")).toEqual(drawModuleCover(chosen, "Другий"))
    const letters = { Objects: [], Seed: "0123456789abcdef" }
    expect(drawModuleCover(letters, "Перший").views.large).not.toEqual(drawModuleCover(letters, "Другий").views.large)
  })

  it("draws one constant picture where there is no answer, whatever the name", () => {
    expect(drawModuleCover(undefined, "Таємне")).toEqual(drawModuleCover(null, ""))
  })

  it("shows the main object alone when small and at most one more when medium", () => {
    const { views } = drawModuleCover({ Objects: ["router", "switch", "firewall"], Seed: "a1" }, "Мережа")
    const count = (markup: string) => markup.split('class="obj').length - 1
    expect([count(views.small.markup), count(views.medium.markup), count(views.large.markup)]).toEqual([1, 2, 3])
    expect(views.small.markup + views.medium.markup).not.toContain('class="bg"')
  })

  it("leaves out an id it does not know and never writes the name into the drawing", () => {
    expect(drawModuleCover({ Objects: ["nothing", "key"], Seed: "a1" }, "x")).toEqual(drawModuleCover({ Objects: ["key"], Seed: "a1" }, "x"))
    for (let seed = 0; seed < 60; seed++) {
      const markup = JSON.stringify(drawModuleCover({ Objects: [], Seed: String(seed) }, "<script>Ж</script>").views)
      expect(markup).not.toMatch(/script|Ж|NaN|undefined|Infinity/)
    }
  })

  it("draws every part and every background from whole drawings", () => {
    for (const id of Object.keys(PARTS)) {
      for (let seed = 0; seed < 8; seed++) expect(JSON.stringify(drawModuleCover({ Objects: [id, "host"], Seed: `${id}${seed}` }, "x").views)).not.toMatch(/NaN|undefined|Infinity/)
    }
  })

  it("has a readable name (4.5:1) and visible lines (3:1) on every ground in both themes", () => {
    for (const dark of [false, true]) {
      const grounds = values(dark, "g")
      expect(grounds).toHaveLength(3)
      expect(values(dark, "i")).toHaveLength(1)
      expect(values(dark, "a")).toHaveLength(4)
      for (const ground of grounds) {
        expect(contrast(values(dark, "i")[0], ground)).toBeGreaterThanOrEqual(4.5)
        for (const accent of values(dark, "a")) expect(contrast(accent, ground)).toBeGreaterThanOrEqual(3)
      }
    }
  })

  it("takes no colour of an event, and stays readable printed and with forced colours", () => {
    expect(css).not.toMatch(/var\(--(ev-|ib-ice|ib-action|ib-brand|primary|accent)/)
    expect(css).toContain("@media (forced-colors:active)")
    expect(css).toContain("@media print")
  })
})
