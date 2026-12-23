import { afterEach, describe, expect, it } from "vitest"
import { cacheGeneration, clearPageCache, hasCached, MAX_ENTRIES, recall, remember } from "./pageCache"

afterEach(() => clearPageCache())

describe("page cache", () => {
  it("keeps the newest entries only", () => {
    const now = cacheGeneration()
    for (let i = 0; i < MAX_ENTRIES; i++) remember(`k${i}`, i, now)
    remember("k0", "again", now)
    remember("one more", 1, now)
    expect(recall("k0")).toBe("again")
    expect(hasCached("k1")).toBe(false)
    expect(hasCached("k2")).toBe(true)
  })

  it("takes nothing from a screen that was there before the clear", () => {
    const before = cacheGeneration()
    clearPageCache()
    remember("list", ["of the previous account"], before)
    expect(hasCached("list")).toBe(false)
  })
})
