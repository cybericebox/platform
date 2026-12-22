// The picture a module gets when nobody uploaded a cover: a tint and a 3x3 pattern of cubes drawn from its name.
// No files and no server. The catalog and the event sites must draw the same picture for the same module, so this
// file, its test, auto-cover.css and tests/auto-cover-vectors.json are identical copies in both repositories.
// The seed is the name: it is the only thing both sites know about a module.

// The hues of the design system's light series, the same in both themes: a module keeps its colour.
export const COVER_HUES = ["#2a78d6", "#eb6834", "#1baf7a", "#e87ba4", "#008300", "#eda100", "#e34948", "#0f9fb8", "#b0651a", "#b04ad0"] as const

export type AutoCoverPattern = { hue: string; cells: boolean[] }

// FNV-1a, 32 bit.
function hash(text: string): number {
  let value = 2166136261
  for (let i = 0; i < text.length; i++) {
    value ^= text.charCodeAt(i)
    value = Math.imul(value, 16777619)
  }
  return value >>> 0
}

export function coverName(name: string): string {
  return name.normalize("NFC").replace(/\s+/g, " ").trim()
}

export function autoCoverPattern(name: string): AutoCoverPattern {
  const seed = coverName(name)
  // An empty pattern reads as a missing picture: light the middle cube then.
  const bits = (hash(`cubes:${seed}`) >>> 7) & 0x1ff || 0x10
  return { hue: COVER_HUES[hash(seed) % COVER_HUES.length], cells: Array.from({ length: 9 }, (_, i) => Boolean((bits >> i) & 1)) }
}
