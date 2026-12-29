import { describe, expect, it } from "vitest"
import { shortDateTime, shortDay } from "./shortDate"

const now = new Date(2026, 11, 26, 21, 0)

describe("the short date of tables", () => {
  it("says day, month and time, and the year only for another year", () => {
    expect(shortDateTime(new Date(2026, 11, 26, 18, 40), { now })).toBe("26.12, 18:40")
    expect(shortDateTime(new Date(2025, 0, 2, 9, 5, 7), { now, seconds: true })).toBe("02.01.25, 09:05:07")
    expect(shortDay(new Date(2026, 0, 2), now)).toBe("02.01")
    expect(shortDateTime("nonsense")).toBe("—")
  })
})
