// The shared header core is the same bytes in every frontend: main, id, admin, exercises and event keep identical copies
// of these files and of this list (the repositories have no shared package). A change goes to all five, with the list.
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { expect, test } from "vitest"

const list = JSON.parse(readFileSync(join(import.meta.dirname, "core.sha256.json"), "utf8")) as Record<string, string>

test.each(Object.entries(list))("%s is the shared copy", (file, sum) => {
  expect(createHash("sha256").update(readFileSync(join(import.meta.dirname, file))).digest("hex")).toBe(sum)
})
