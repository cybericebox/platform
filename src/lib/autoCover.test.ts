// The drawn cover: the same picture for the same module on every site (this test, autoCover, its styles and
// tests/auto-cover-vectors.json are identical copies in both repositories).
import { describe, expect, it } from "vitest"

import vectors from "../../tests/auto-cover-vectors.json"
import { autoCoverPattern, COVER_HUES } from "./autoCover"

const bits = (cells: boolean[]) => cells.map((on) => (on ? "1" : "0")).join("")

describe("drawn module cover", () => {
  it("draws from the hues of the vectors", () => {
    expect([...COVER_HUES]).toEqual(vectors.hues)
  })

  it.each(vectors.covers)("draws '$name'", ({ name, hue, cells }) => {
    const pattern = autoCoverPattern(name)
    expect([pattern.hue, bits(pattern.cells)]).toEqual([hue, cells])
  })

  it("never draws an empty pattern", () => {
    for (let i = 0; i < 2000; i++) expect(autoCoverPattern(`module ${i}`).cells).toContain(true)
  })
})
