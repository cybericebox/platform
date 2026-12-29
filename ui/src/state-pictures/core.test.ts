// The state pictures are the same bytes here and in the landing (another repository): both keep these files and this
// list. A change goes to both, with the list.
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { expect, test } from "vitest"

const list = JSON.parse(readFileSync(join(import.meta.dirname, "core.sha256.json"), "utf8")) as Record<string, string>

test.each(Object.entries(list))("%s is the shared copy", (file, sum) => {
  expect(createHash("sha256").update(readFileSync(join(import.meta.dirname, file))).digest("hex")).toBe(sum)
})
