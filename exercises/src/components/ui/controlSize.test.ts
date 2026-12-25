import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

// One height for every one-line field, list and button (32px, 44px on touch screens): it is set in the shared components, and
// nobody sets another beside them.
const SRC = join(process.cwd(), "src")
const files = (readdirSync(SRC, { recursive: true }) as string[]).filter((name) => name.endsWith(".tsx") && !name.endsWith(".test.tsx"))
const CONTROL = /<(Button|DateTimePicker|Input|SelectMenu|CheckMenu|RefField|TagInput)\b(?:[^<>]|=>|<[^>]*>)*?>/g
const OTHER_HEIGHT = /(?<![\w:-])(?:min-)?h-(?:[5-7]|9|1[0-2]|\[)/

/** Controls inside one composed field: the frame has the common height, they fill it. */
const INSIDE_A_FIELD = ["exercises/editor/tasks/AnswerValues.tsx"]

/** The control's own attributes: elements passed inside it (an icon) keep their sizes. */
const ownText = (tag: string) =>
  tag
    .split("<")
    .slice(1)
    .map((part, index) => (index === 0 ? part : part.slice(part.indexOf(">") + 1)))
    .join(" ")

describe("control size", () => {
  it.each(files)("%s sets no height of its own on a control", (name) => {
    if (INSIDE_A_FIELD.some((known) => name.endsWith(known))) return
    const text = readFileSync(join(SRC, name), "utf8")
    const wrong = [...text.matchAll(CONTROL)].map((match) => match[0]).filter((tag) => OTHER_HEIGHT.test(ownText(tag)))
    expect(wrong.map((tag) => tag.slice(0, 160))).toEqual([])
  })
})
