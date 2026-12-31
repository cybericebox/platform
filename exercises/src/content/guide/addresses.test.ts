import fs from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

// Old addresses are an ordinary 404: nothing forwards from them, so nothing of ours may still point at one.
const OLD = /["'`(]\/assistant(?![\w-])|\/guide\/(zavdannia|pidzavdannia|prapory|stan|pidkazky|notatky|infrastruktura|merezha|pryklady|prystroi|obrazy|testuvannia|publikatsiia|arkhiv|pomylky|rekomendatsii)\b/

const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const full = path.join(dir, entry.name)
  return entry.isDirectory() ? files(full) : /\.(tsx?|json)$/.test(entry.name) && !/\.test\./.test(entry.name) ? [full] : []
})

describe("addresses", () => {
  it("no old address is left in the code or the texts", () => {
    const found = [...files("src"), ...files("messages")].filter((file) => !file.includes("/api/") && OLD.test(fs.readFileSync(file, "utf8")))
    expect(found).toEqual([])
  })
})
