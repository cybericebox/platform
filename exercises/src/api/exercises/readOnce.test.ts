import { expect, it, vi } from "vitest"
import { readOnce } from "./readOnce"

it("asks once for callers of the same turn and again later", async () => {
  const read = vi.fn(async (key: string) => key)
  const once = readOnce(read)
  await Promise.all([once("a"), once("a"), once("b")])
  expect(read).toHaveBeenCalledTimes(2)
  await once("a")
  expect(read).toHaveBeenCalledTimes(3)
})
