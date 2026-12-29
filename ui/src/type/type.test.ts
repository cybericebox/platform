import {readdirSync, readFileSync, statSync} from "node:fs"
import {dirname, join, relative} from "node:path"
import {fileURLToPath} from "node:url"
import {describe, expect, it} from "vitest"

// One type for every site (ui/styles/type.css): no site loads a font, names one or sets the base of the page.
const platform = join(dirname(fileURLToPath(import.meta.url)), "../../..")
const sites = ["admin", "exercises", "event", "id"]
const styles = (dir: string): string[] => readdirSync(dir).flatMap(name => {
  const path = join(dir, name)
  return statSync(path).isDirectory() ? styles(path) : name.endsWith(".css") ? [path] : []
})
// The design system copy is checked by checksum and stays as it is: type.css is imported after it and wins.
const copies = [join("src", "styles", "ds", "tokens.css"), join("exercises", "src", "styles", "ds-tokens.css")]
const forbidden: [string, RegExp][] = [
  ["a font of its own", /@font-face\s*\{[^}]*Geist|--ib-(font|mono)\s*:/],
  ["the base of the page", /(^|[}\s,;])body(\.[\w-]+)*\s*\{[^}]*(?<![-\w])(font|font-size|line-height)\s*:/],
  ["a font smoothing", /font-smoothing/],
]

describe("one type for every site", () => {
  it.each(sites)("%s takes it from ui", site => {
    const offenders = styles(join(platform, site, "src")).filter(path => !copies.some(copy => path.endsWith(copy))).flatMap(path => {
      const css = readFileSync(path, "utf8").replace(/\/\*[\s\S]*?\*\//g, "")
      return forbidden.filter(([, pattern]) => pattern.test(css)).map(([what]) => `${relative(platform, path)}: ${what}`)
    })
    expect(offenders).toEqual([])
  })
})
