import { readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

// The words of the product: a module holds variants, a variant holds tasks («завдання»); the answer is a «прапор».
// «прапорець» is a checkbox only, so a key that means one goes into CHECKBOX_KEYS.
const OLD_UK = /підзавдан|прапорец|прапорц/i
const OLD_EN = /sub-?task|exercise(?!\.(?:json|ya?ml))(?<!cib-exercise)/i
const CHECKBOX_KEYS = new Set<string>()
// The name of the site; a module inside it is a «module».
const SITE_NAME_EN = /exercise catalog/gi

const root = process.cwd()
const files = (dir: string, suffix: string) => readdirSync(join(root, dir)).filter((name) => name.endsWith(suffix)).map((name) => join(dir, name))
const messages = (path: string) => Object.entries(JSON.parse(readFileSync(join(root, path), "utf8")) as Record<string, string>)
const offenders = (paths: string[], old: RegExp) => paths.flatMap((path) =>
  messages(path).filter(([key, text]) => !CHECKBOX_KEYS.has(key) && old.test(text.replace(/\{[^}]*\}/g, "").replace(SITE_NAME_EN, ""))).map(([key]) => `${path}: ${key}`))

describe("the words of modules and tasks", () => {
  it("keeps the old Ukrainian words out of the messages", () => {
    expect(offenders(["messages/uk.json", "../ui/errors/uk.json", "../ui/errors/module.uk.json", "messages/errors.override.uk.json", ...files("messages/editor", ".uk.json")], OLD_UK)).toEqual([])
  })

  // The error catalog (ui/errors/en.json) comes from the backend's error catalog: its words are the backend's.
  it("keeps the old English words out of the messages", () => {
    expect(offenders(["messages/en.json", ...files("messages/editor", ".en.json")], OLD_EN)).toEqual([])
  })

  it("keeps the old words out of the guide", () => {
    const pages = files("src/content/guide", ".ts").filter((path) => !path.endsWith(".test.ts"))
    expect(pages.filter((path) => OLD_UK.test(readFileSync(join(root, path), "utf8")))).toEqual([])
  })
})
