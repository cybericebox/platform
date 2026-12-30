import { readdirSync, readFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { describe, expect, it } from "vitest"

// A form the browser sends itself (the page not ready yet) must never build an address out of what was typed.
const roots = [resolve(process.cwd(), "src"), resolve(process.cwd(), "../ui/src")]
const sources = roots.flatMap((root) => (readdirSync(root, { recursive: true }) as string[])
  .filter((name) => name.endsWith(".tsx") && !name.endsWith(".test.tsx") && !name.includes("fixtures"))
  .map((name) => join(root, name)))

describe("forms", () => {
  it("are all sent by POST when the browser sends one itself", () => {
    const bare = sources.flatMap((file) => [...readFileSync(file, "utf8").matchAll(/^(?!\s*(?:\/\/|\*)).*?<form(?=[\s])[^\n]*(?:\n[^\n]*){0,2}/gm)]
      .filter((match) => !match[0].includes('method="post"')).map((match) => `${file}: ${match[0].trim().slice(0, 100)}`))
    expect(bare).toEqual([])
  })
})
