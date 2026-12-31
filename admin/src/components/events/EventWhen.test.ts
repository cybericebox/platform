import { describe, expect, it } from "vitest"
import { whenText } from "./EventWhen"

const t = (key: string, vars?: Record<string, string>) => `${key.split(".").pop()} ${vars?.date}`
const year = new Date().getFullYear()
const at = (month: number, day: number, hour: number, y = year) => new Date(y, month - 1, day, hour, 0).toISOString()

describe("when an event runs", () => {
  it("says both dates, and the time alone for a finish on the same day", () => {
    expect(whenText(t, { StartAt: at(12, 28, 10), FinishAt: at(12, 31, 18) })).toBe("28.12, 10:00 – 31.12, 18:00")
    expect(whenText(t, { StartAt: at(1, 2, 12), FinishAt: at(1, 2, 16) })).toBe("02.01, 12:00 – 16:00")
  })

  it("adds the year only to a date of another year", () => {
    const past = String((year - 1) % 100).padStart(2, "0")
    expect(whenText(t, { StartAt: at(12, 28, 10, year - 1), FinishAt: at(1, 2, 12) })).toBe(`28.12.${past}, 10:00 – 02.01, 12:00`)
    expect(whenText(t, { StartAt: at(1, 2, 12, year - 1), FinishAt: at(1, 2, 16, year - 1) })).toBe(`02.01.${past}, 12:00 – 16:00`)
  })

  it("says what is known when a date is missing", () => {
    expect(whenText(t, { StartAt: at(12, 25, 10) })).toBe("from 25.12, 10:00")
    expect(whenText(t, { FinishAt: at(12, 25, 10) })).toBe("until 25.12, 10:00")
    expect(whenText(t, {})).toBe("—")
  })
})
