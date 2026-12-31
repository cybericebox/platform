import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

// One height for every one-line field, list and button (32px, 44px on touch screens): it is set in the shared components, and
// nobody sets another beside them.
const SRC = join(process.cwd(), "src")
// The shared components of ui/ are held to the same rule.
const under = (dir: string) => (readdirSync(join(SRC, dir), { recursive: true }) as string[]).map((name) => join(dir, name))
const files = [...(readdirSync(SRC, { recursive: true }) as string[]), ...under("../../ui/src")].filter((name) => name.endsWith(".tsx") && !name.endsWith(".test.tsx") && !/user-menus|state-pictures/.test(name))
const CONTROL = /<(Button|SaveButton|Input|NumberField|PlainNumberField|PasswordInput|SelectMenu|DateTimePicker|Segmented|SearchInput)\b(?:[^<>]|=>|<[^>]*>)*?>/g
const OTHER_HEIGHT = /(?<![\w:-])(?:min-)?h-(?:[5-7]|9|1[0-2]|\[)/

/** The control's own attributes: elements passed inside it (an icon) keep their sizes. */
const ownText = (tag: string) =>
  tag
    .split("<")
    .slice(1)
    .map((part, index) => (index === 0 ? part : part.slice(part.indexOf(">") + 1)))
    .join(" ")

describe("control size", () => {
  it("has no small or large button", () => {
    const button = readFileSync(join(SRC, "../../ui/src/button/button.tsx"), "utf8")
    expect(button).not.toMatch(/\b(sm|lg): |ib-btn--(sm|lg)/)
    const look = readFileSync(join(SRC, "../../ui/src/button/button.css"), "utf8")
    expect(look).toContain("height:var(--ib-control-h);padding:0 var(--ib-4)")
    expect(look).toContain("@media (pointer:coarse){.ib-btn{height:44px}}")
  })

  it.each(files)("%s sets no height of its own on a control", (name) => {
    const text = readFileSync(join(SRC, name), "utf8")
    const wrong = [...text.matchAll(CONTROL)].map((match) => match[0]).filter((tag) => OTHER_HEIGHT.test(ownText(tag)))
    expect(wrong.map((tag) => tag.slice(0, 160))).toEqual([])
  })
})
