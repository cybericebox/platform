import { describe, expect, it } from "vitest"
import { dayOf, offeredStarts } from "./bookingStarts"

describe("the starts a booking offers", () => {
  const at = (hours: number, minutes: number) => new Date(2030, 0, 5, hours, minutes).toISOString()
  const now = new Date(2030, 0, 5, 9, 50).getTime()

  it("are the whole and half hours of the browser's clock still ahead", () => {
    expect(offeredStarts([at(9, 30), at(10, 15), at(10, 30), at(10, 45), at(11, 0)], now)).toEqual([at(10, 30), at(11, 0)])
    expect(offeredStarts(null, now)).toEqual([])
  })

  it("name their day on the browser's clock", () => {
    expect(dayOf(at(0, 30))).toBe("2030-01-05")
  })
})
