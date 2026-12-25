import { existsSync, readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

// The words of the product: here the content is a «завдання» (task), the answer is a «прапор». «Модуль» is a word of
// the catalog site only.
// «прапорець» is a checkbox only, so a key that means one goes into CHECKBOX_KEYS.
const OLD_UK = /підзавдан|прапорец|прапорц|вправ/i
const OLD_EN = /sub-?task|exercise(?!\.(?:json|ya?ml))(?<!cib-exercise)/i
const CHECKBOX_KEYS = new Set<string>()
// The name of the catalog site.
const SITE_NAME_EN = /exercise catalog/gi

const root = process.cwd()
const files = (dir: string, suffix: string) => !existsSync(join(root, dir)) ? [] : readdirSync(join(root, dir)).filter((name) => name.endsWith(suffix)).map((name) => join(dir, name))
const messages = (path: string) => Object.entries(JSON.parse(readFileSync(join(root, path), "utf8")) as Record<string, string>)
const offenders = (paths: string[], old: RegExp) => paths.flatMap((path) =>
  messages(path).filter(([key, text]) => !CHECKBOX_KEYS.has(key) && old.test(text.replace(/\{[^}]*\}/g, "").replace(SITE_NAME_EN, ""))).map(([key]) => `${path}: ${key}`))

const MODULE = /модул|\bmodules?\b/i
// Keys that may still say «модуль».
const MODULE_KEYS = new Set<string>([])

describe("the words of tasks", () => {
  it("keeps the old Ukrainian words out of the messages", () => {
    expect(offenders(["messages/uk.json", "messages/errors.uk.json", ...files("messages/editor", ".uk.json")], OLD_UK)).toEqual([])
  })

  // messages/errors.en.json comes from the backend's error catalog: its words are the backend's.
  it("keeps the old English words out of the messages", () => {
    expect(offenders(["messages/en.json", ...files("messages/editor", ".en.json")], OLD_EN)).toEqual([])
  })

  it("keeps «модуль» out of the messages", () => {
    const all = ["messages/uk.json", "messages/en.json", "messages/errors.uk.json", "messages/errors.en.json", ...files("messages/editor", ".json")]
    expect(offenders(all, MODULE).filter((line) => !MODULE_KEYS.has(line.split(": ")[1]))).toEqual([])
  })
})
